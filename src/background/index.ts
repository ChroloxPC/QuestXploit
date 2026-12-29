/*
 * QuestXploit v1.0 — Cross-browser Background Script / Service Worker
 * Works on Chrome MV3 (service_worker + offscreen) and Firefox MV3 (background.scripts).
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import {
  ACTIONS,
  DISCORD_HOSTS,
  MSG_SOURCE,
  QUEST_HOME_URLS,
  STORAGE_KEYS
} from "../shared/constants";
import type { HeartbeatContract } from "../shared/types";
import { getWasmCore, type QuestXploitWasm } from "../shared/wasm-core";

declare const __QX_FIREFOX_BUILD__: boolean;

const ext = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome;

let wasmCore: QuestXploitWasm | null = null;
void getWasmCore().then((w) => {
  wasmCore = w;
  if (w) console.debug(`[QuestXploit] Rust/WASM core ready v${w.version()}`);
});

interface HeartbeatEntry {
  intervalId: ReturnType<typeof setInterval> | null;
  refRuleId: number | null;
  tabId: number | undefined;
  sessionId: number;
}

interface PendingTab {
  origin: string;
  createdAt: number;
  navigating: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

const heartbeats = new Map<string, HeartbeatEntry>();
const pendingTabs = new Map<number, PendingTab>();
const activeRuleIds = new Set<number>();

let ruleIdCounter = 100;
let offscreenPromise: Promise<boolean> | null = null;
const PENDING_TTL_MS = 180_000;

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function isDiscordSender(sender: chrome.runtime.MessageSender): boolean {
  try {
    const u = new URL(sender?.tab?.url ?? "");
    return u.protocol === "https:" && (DISCORD_HOSTS as readonly string[]).includes(u.hostname);
  } catch {
    return false;
  }
}

function isExtensionSender(sender: chrome.runtime.MessageSender): boolean {
  try {
    if (typeof sender?.url !== "string") return false;
    const extUrl = new URL(ext.runtime.getURL(""));
    const srcUrl = new URL(sender.url);
    return srcUrl.protocol === extUrl.protocol && srcUrl.host === extUrl.host;
  } catch {
    return false;
  }
}

function isAuthorized(sender: chrome.runtime.MessageSender): boolean {
  return isDiscordSender(sender) || isExtensionSender(sender);
}

function validateDiscordSaysUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  if (wasmCore && !wasmCore.validateDiscordSaysUrl(raw)) return null;
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      !host.endsWith(".discordsays.com") ||
      host.startsWith(".") ||
      host.includes("..")
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

function isValidReferer(raw: unknown, allowedHost: string): boolean {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  if (wasmCore) return wasmCore.validateReferer(raw, allowedHost);
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    if (u.hostname === "discord.com") {
      return u.pathname === "/channels/@me" || u.pathname === "/quest-home";
    }
    return u.hostname === allowedHost;
  } catch {
    return false;
  }
}

async function safeParseBody(res: Response): Promise<unknown> {
  try {
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* DeclarativeNetRequest dynamic rule allocator (no collisions)               */
/* -------------------------------------------------------------------------- */

const staleCleanupDone = (async () => {
  try {
    const rules = await ext.declarativeNetRequest.getDynamicRules();
    const staleIds = rules.filter((r) => r.priority === 10).map((r) => r.id);
    if (staleIds.length > 0) {
      await ext.declarativeNetRequest.updateDynamicRules({ addRules: [], removeRuleIds: staleIds });
    }
  } catch {
    /* ignore */
  }
})();

function nextRuleId(): number {
  if (wasmCore) {
    const id = wasmCore.allocRuleId();
    if (!activeRuleIds.has(id)) {
      activeRuleIds.add(id);
      return id;
    }
  }
  for (let i = 0; i < 10_000; i++) {
    const id = ruleIdCounter++;
    if (ruleIdCounter > 999_999) ruleIdCounter = 100;
    if (!activeRuleIds.has(id)) {
      activeRuleIds.add(id);
      return id;
    }
  }
  return 100 + Math.floor(Math.random() * 900_000);
}

async function addRefererRule(urlFilter: string, referer: string): Promise<number> {
  await staleCleanupDone;
  const id = nextRuleId();
  try {
    await ext.declarativeNetRequest.updateDynamicRules({
      addRules: [
        {
          id,
          priority: 10,
          action: {
            type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
            requestHeaders: [
              {
                header: "Referer",
                operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
                value: referer
              }
            ]
          },
          condition: {
            urlFilter,
            resourceTypes: ["xmlhttprequest", "other"] as chrome.declarativeNetRequest.ResourceType[]
          }
        }
      ],
      removeRuleIds: []
    });
    return id;
  } catch (err) {
    activeRuleIds.delete(id);
    throw err;
  }
}

async function removeRefererRule(id: number | null): Promise<void> {
  if (id == null) return;
  activeRuleIds.delete(id);
  wasmCore?.releaseRuleId(id);
  try {
    await ext.declarativeNetRequest.updateDynamicRules({ addRules: [], removeRuleIds: [id] });
  } catch {
    /* already removed */
  }
}

function stopHeartbeat(questId: string): void {
  const entry = heartbeats.get(questId);
  if (!entry) return;
  if (entry.intervalId) clearInterval(entry.intervalId);
  if (entry.refRuleId != null) void removeRefererRule(entry.refRuleId);
  heartbeats.delete(questId);
}

/* -------------------------------------------------------------------------- */
/* Chrome Offscreen Audio Keep-Alive (no-op on Firefox)                       */
/* -------------------------------------------------------------------------- */

async function ensureOffscreen(): Promise<boolean> {
  if (__QX_FIREFOX_BUILD__ || !ext.offscreen?.createDocument) return false;
  if (offscreenPromise) return offscreenPromise;

  offscreenPromise = (async () => {
    try {
      if (ext.runtime.getContexts) {
        const existing = await ext.runtime.getContexts({
          contextTypes: ["OFFSCREEN_DOCUMENT" as chrome.runtime.ContextType],
          documentUrls: [ext.runtime.getURL("of.html")]
        });
        if (existing.length > 0) return true;
      }
      await ext.offscreen!.createDocument!({
        url: "of.html",
        reasons: ["AUDIO_PLAYBACK" as chrome.offscreen.Reason],
        justification: "Keep-alive background audio stream during quest automation."
      });
      return true;
    } catch (err) {
      const msg = String((err as Error)?.message ?? err).toLowerCase();
      return msg.includes("already") || msg.includes("single offscreen");
    }
  })().finally(() => {
    offscreenPromise = null;
  });

  return offscreenPromise;
}

async function closeOffscreen(): Promise<void> {
  if (__QX_FIREFOX_BUILD__ || !ext.offscreen?.closeDocument) return;
  try {
    await ext.offscreen.closeDocument();
  } catch {
    /* ignore */
  }
}

/* -------------------------------------------------------------------------- */
/* Pending Quest-Home Tab Navigation                                          */
/* -------------------------------------------------------------------------- */

async function persistPendingTabs(): Promise<void> {
  try {
    const now = Date.now();
    const out: Record<string, { origin: string; createdAt: number }> = {};
    for (const [id, tab] of pendingTabs.entries()) {
      if (now - tab.createdAt < PENDING_TTL_MS) {
        out[String(id)] = { origin: tab.origin, createdAt: tab.createdAt };
      }
    }
    await ext.storage.session?.set?.({ [STORAGE_KEYS.PENDING_TABS]: out });
  } catch {
    /* ignore */
  }
}

async function trackPendingTab(tabId: number, origin: string): Promise<void> {
  if (!Number.isInteger(tabId)) return;
  pendingTabs.set(tabId, { origin, createdAt: Date.now(), navigating: false });
  await persistPendingTabs();
}

async function clearPendingTab(tabId: number): Promise<void> {
  const entry = pendingTabs.get(tabId);
  if (entry?.timer) clearTimeout(entry.timer);
  if (pendingTabs.delete(tabId)) await persistPendingTabs();
}

async function getPendingTab(tabId: number): Promise<PendingTab | null> {
  let entry = pendingTabs.get(tabId);
  if (!entry) {
    try {
      const res = await ext.storage.session?.get?.(STORAGE_KEYS.PENDING_TABS);
      const saved = (res?.[STORAGE_KEYS.PENDING_TABS] as Record<string, PendingTab> | undefined)?.[
        String(tabId)
      ];
      if (saved) {
        entry = { origin: saved.origin, createdAt: saved.createdAt, navigating: false };
        pendingTabs.set(tabId, entry);
      }
    } catch {
      /* ignore */
    }
  }
  if (!entry) return null;
  if (Date.now() - entry.createdAt > PENDING_TTL_MS) {
    await clearPendingTab(tabId);
    return null;
  }
  return entry;
}

async function requestQuestHomeNav(tabId: number): Promise<boolean> {
  for (let i = 0; i < 8; i++) {
    const res = await new Promise<{ ok?: boolean; retry?: boolean }>((resolve) => {
      try {
        ext.tabs.sendMessage(tabId, { action: ACTIONS.CLICK_QUESTS_NAV }, (reply) => {
          if (ext.runtime.lastError) return resolve({ ok: false, retry: true });
          resolve((reply as { ok?: boolean }) ?? { ok: false });
        });
      } catch {
        resolve({ ok: false, retry: true });
      }
    });
    if (res.ok) return true;
    if (!res.retry) return false;
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

ext.tabs?.onRemoved?.addListener((tabId) => {
  void clearPendingTab(tabId);
  for (const [questId, entry] of heartbeats.entries()) {
    if (entry.tabId === tabId) stopHeartbeat(questId);
  }
});

ext.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  void (async () => {
    const pending = await getPendingTab(tabId);
    if (!pending || pending.navigating) return;
    let url: URL;
    try {
      url = new URL(changeInfo.url ?? tab?.url ?? "");
    } catch {
      return;
    }
    if (!/^(canary\.|ptb\.)?discord\.com$/.test(url.hostname)) return;
    if (url.pathname.startsWith("/quest-home")) {
      await clearPendingTab(tabId);
      return;
    }
    if (
      !url.pathname.startsWith("/login") &&
      !url.pathname.startsWith("/register") &&
      url.pathname.startsWith("/channels/")
    ) {
      pending.navigating = true;
      pending.timer = setTimeout(() => {
        void requestQuestHomeNav(tabId).finally(() => void clearPendingTab(tabId));
      }, 300);
    }
  })().catch(() => {});
});

/* -------------------------------------------------------------------------- */
/* Contract validation                                                        */
/* -------------------------------------------------------------------------- */

interface NormalizedContract {
  endpoint: string;
  method: "POST";
  headers: Record<string, string>;
  body?: string;
  intervalMs?: number;
  maxTicks?: number;
  refererUrlFilter: string;
  activityReferrer: string;
  stopConditions?: HeartbeatContract["stopConditions"];
}

function normalizeContract(raw: unknown): NormalizedContract | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const c = raw as HeartbeatContract;
  if (wasmCore) {
    try {
      const checked = wasmCore.validateContract(JSON.stringify(c));
      if (!checked) return null;
    } catch {
      /* fall through to TS validator */
    }
  }
  const url = validateDiscordSaysUrl(c.endpoint);
  if (!url || !url.pathname.startsWith("/.proxy/acf/") || url.search || url.hash) return null;

  const method = String(c.method ?? "POST").toUpperCase();
  if (method !== "POST") return null;
  if (c.body != null && (typeof c.body !== "string" || c.body.length > 128 * 1024)) return null;

  const headers: Record<string, string> = {};
  if (c.headers != null) {
    if (typeof c.headers !== "object" || Array.isArray(c.headers)) return null;
    for (const [k, v] of Object.entries(c.headers)) {
      if (!k || k.length > 128 || typeof v !== "string" || v.length > 8192) return null;
      headers[k] = v;
    }
  }

  const fallbackReferrer = `https://${url.hostname}/?platform=desktop`;
  const activityReferrer =
    typeof c.activityReferrer === "string" &&
    validateDiscordSaysUrl(c.activityReferrer)?.hostname === url.hostname
      ? c.activityReferrer
      : fallbackReferrer;

  return {
    endpoint: url.toString(),
    method: "POST",
    headers,
    body: c.body,
    intervalMs: c.intervalMs,
    maxTicks: c.maxTicks,
    refererUrlFilter: `||${url.hostname}/.proxy/acf/`,
    activityReferrer,
    stopConditions: c.stopConditions
  };
}

/* -------------------------------------------------------------------------- */
/* Message router                                                             */
/* -------------------------------------------------------------------------- */

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object" || !isAuthorized(sender)) {
    sendResponse({ ok: false, error: "Unauthorized" });
    return false;
  }

  const action = (msg as { action?: string }).action;

  if (action === ACTIONS.OPEN_QUEST_HOME) {
    void (async () => {
      try {
        const tabs = await ext.tabs.query({ url: QUEST_HOME_URLS });
        const target = tabs.find((t) => t.active) ?? tabs[0];
        if (target?.id != null) {
          if (target.windowId != null && typeof ext.windows?.update === "function") {
            await ext.windows.update(target.windowId, { focused: true }).catch(() => {});
          }
          await ext.tabs.update(target.id, { active: true });
          sendResponse({ ok: true, reused: true, tabId: target.id });
          return;
        }
        const created = await ext.tabs.create({ url: "https://discord.com/app", active: true });
        if (created?.id != null) await trackPendingTab(created.id, "https://discord.com");
        sendResponse({ ok: true, reused: false, tabId: created?.id ?? null });
      } catch (err) {
        sendResponse({ ok: false, error: String((err as Error)?.message ?? err) });
      }
    })();
    return true;
  }

  if (action === ACTIONS.RESET_STATE) {
    if (!isDiscordSender(sender)) {
      sendResponse({ success: false, error: "Unauthorized" });
      return false;
    }
    ext.storage.local
      .remove([STORAGE_KEYS.SEQUENTIAL_MODE, STORAGE_KEYS.KEEPALIVE_MUTE])
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, error: String(err?.message ?? err) }));
    return true;
  }

  if (action === ACTIONS.GET_MODE) {
    ext.storage.local.get({ [STORAGE_KEYS.SEQUENTIAL_MODE]: true }, (res) => {
      sendResponse({ sequentialMode: Boolean(res[STORAGE_KEYS.SEQUENTIAL_MODE]) });
    });
    return true;
  }

  if (action === ACTIONS.SET_MODE) {
    const val = Boolean((msg as { sequentialMode?: boolean }).sequentialMode);
    ext.storage.local.set({ [STORAGE_KEYS.SEQUENTIAL_MODE]: val }, () => {
      sendResponse({ success: true, sequentialMode: val });
    });
    return true;
  }

  if (action === ACTIONS.KEEPALIVE_MUTE_GET) {
    ext.storage.local.get({ [STORAGE_KEYS.KEEPALIVE_MUTE]: false }, (res) => {
      sendResponse({ keepAliveMuted: Boolean(res[STORAGE_KEYS.KEEPALIVE_MUTE]) });
    });
    return true;
  }

  if (action === ACTIONS.KEEPALIVE_MUTE_SET) {
    const muted = Boolean((msg as { muted?: boolean }).muted);
    ext.storage.local.set({ [STORAGE_KEYS.KEEPALIVE_MUTE]: muted }, () => {
      sendResponse({ success: true, keepAliveMuted: muted });
    });
    return true;
  }

  if (action === ACTIONS.DATA_CONSENT_STATUS) {
    sendResponse({ success: true, granted: true });
    return false;
  }

  if (action === ACTIONS.WASM_STATUS) {
    void getWasmCore().then((w) => {
      wasmCore = w;
      sendResponse({ ok: Boolean(w), version: w?.version() ?? null });
    });
    return true;
  }

  if (action === ACTIONS.WASM_FILTER_REGIONS) {
    const query = String((msg as { query?: string }).query ?? "");
    void getWasmCore().then((w) => {
      wasmCore = w;
      sendResponse({ ok: Boolean(w), regions: w ? w.filterRegions(query) : [] });
    });
    return true;
  }

  if (action === ACTIONS.WASM_LOG_PUSH) {
    const { ts, level, text } = msg as { ts?: string; level?: string; text?: string };
    void getWasmCore().then((w) => {
      wasmCore = w;
      if (w && text) w.pushLog(String(ts ?? ""), String(level ?? "info"), String(text));
      sendResponse({ ok: Boolean(w) });
    });
    return true;
  }

  if (action === ACTIONS.WASM_LOG_DUMP) {
    void getWasmCore().then((w) => {
      wasmCore = w;
      sendResponse({ ok: Boolean(w), logs: w ? w.dumpLogs() : [] });
    });
    return true;
  }

  if (action === ACTIONS.REGIONAL_CONSENT_GET) {
    ext.storage.local
      .get({ [STORAGE_KEYS.REGIONAL_CONSENT]: false })
      .then((res) => sendResponse({ success: true, granted: res?.[STORAGE_KEYS.REGIONAL_CONSENT] === true }))
      .catch((err) => sendResponse({ success: false, granted: false, error: String(err?.message ?? err) }));
    return true;
  }

  if (action === ACTIONS.REGIONAL_CONSENT_SET) {
    const granted = (msg as { granted?: boolean }).granted === true;
    ext.storage.local
      .set({ [STORAGE_KEYS.REGIONAL_CONSENT]: granted })
      .then(() => sendResponse({ success: true, granted }))
      .catch((err) => sendResponse({ success: false, error: String(err?.message ?? err) }));
    return true;
  }

  if (action === ACTIONS.AUDIO_START) {
    void (async () => {
      if (!(await ensureOffscreen())) {
        sendResponse({ success: false });
        return;
      }
      const { audioUrl, volume, metadata } = msg as {
        audioUrl?: string;
        volume?: number;
        metadata?: unknown;
      };
      ext.runtime.sendMessage(
        { target: MSG_SOURCE.OFFSCREEN, type: "start", audioUrl, volume, metadata },
        (reply) => sendResponse(reply ?? { success: false })
      );
    })().catch(() => sendResponse({ success: false }));
    return true;
  }

  if (action === ACTIONS.AUDIO_METADATA) {
    ext.runtime.sendMessage(
      { target: MSG_SOURCE.OFFSCREEN, type: "metadata", metadata: (msg as { metadata?: unknown }).metadata },
      () => sendResponse({ success: !ext.runtime.lastError })
    );
    return true;
  }

  if (action === ACTIONS.AUDIO_VOLUME) {
    ext.runtime.sendMessage(
      { target: MSG_SOURCE.OFFSCREEN, type: "volume", volume: (msg as { volume?: number }).volume },
      () => sendResponse({ success: !ext.runtime.lastError })
    );
    return true;
  }

  if (action === ACTIONS.AUDIO_STOP) {
    ext.runtime.sendMessage({ target: MSG_SOURCE.OFFSCREEN, type: "stop" }, () => {
      void closeOffscreen().finally(() => sendResponse({ success: true }));
    });
    return true;
  }

  if (action === ACTIONS.EXCHANGE_ACF) {
    void (async () => {
      try {
        const { _au, _ac, _qi, _ar } = msg as {
          _au?: string;
          _ac?: string;
          _qi?: string | number;
          _ar?: string;
        };
        const url = validateDiscordSaysUrl(_au);
        if (
          !url ||
          !url.pathname.startsWith("/.proxy/acf/") ||
          typeof _ac !== "string" ||
          !_ac ||
          _ac.length > 64 * 1024 ||
          (_qi != null && typeof _qi !== "string" && typeof _qi !== "number") ||
          String(_qi ?? "").length > 128
        ) {
          sendResponse({ success: false, error: "Invalid auth exchange request" });
          return;
        }
        const rawRef = _ar ?? "https://discord.com/quest-home";
        const referer = isValidReferer(rawRef, url.hostname)
          ? rawRef
          : "https://discord.com/quest-home";
        const ruleId = await addRefererRule(`||${url.hostname}/.proxy/acf/`, referer);
        try {
          const res = await fetch(url.toString(), {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              "X-Discord-Quest-ID": String(_qi ?? "")
            },
            body: JSON.stringify({ code: _ac })
          });
          const body = (await safeParseBody(res)) as { token?: string } | null;
          if (!body?.token) {
            sendResponse({ success: false, error: `acf_auth:${res.status}`, status: res.status, body });
            return;
          }
          sendResponse({ success: true, acfToken: body.token });
        } finally {
          await removeRefererRule(ruleId);
        }
      } catch (err) {
        sendResponse({ success: false, error: String((err as Error)?.message ?? err) });
      }
    })();
    return true;
  }

  if (action === ACTIONS.HB_START) {
    void (async () => {
      const { questId, contract, tabId } = msg as {
        questId?: string | number;
        contract?: unknown;
        tabId?: number;
      };
      if (
        (typeof questId !== "string" && typeof questId !== "number") ||
        String(questId).length === 0 ||
        String(questId).length > 128
      ) {
        sendResponse({ success: false, error: "Invalid heartbeat request" });
        return;
      }
      const id = String(questId);
      const norm = normalizeContract(contract);
      if (!norm) {
        sendResponse({ success: false, error: "Invalid heartbeat contract" });
        return;
      }

      const targetTabId = tabId ?? sender?.tab?.id;
      stopHeartbeat(id);
      void ensureOffscreen().catch(() => {});

      const intervalMs = Math.max(5_000, Math.min(norm.intervalMs ?? 30_000, 300_000));
      const maxTicks = Math.max(1, Math.min(norm.maxTicks ?? 120, 500));
      const sessionId = Date.now() + Math.random();
      let ticks = 0;
      let refRuleId: number | null = null;
      let inFlight = false;

      if (norm.refererUrlFilter && norm.activityReferrer) {
        try {
          refRuleId = await addRefererRule(norm.refererUrlFilter, norm.activityReferrer);
        } catch {
          refRuleId = null;
        }
      }

      const cleanup = async () => {
        const ruleToRemove = refRuleId;
        refRuleId = null;
        const cur = heartbeats.get(id);
        if (cur && cur.sessionId === sessionId) stopHeartbeat(id);
        if (ruleToRemove != null) await removeRefererRule(ruleToRemove);
      };

      const emit = (payload: Record<string, unknown>) => {
        if (!targetTabId) return;
        ext.tabs
          .sendMessage(targetTabId, { action: ACTIONS.HB_TICK, questId: id, ...payload })
          .catch((err) => {
            const m = String(err?.message ?? err);
            if (m.includes("No tab with id") || m.includes("Receiving end does not exist")) {
              void cleanup();
            }
          });
      };

      const tick = async () => {
        const cur = heartbeats.get(id);
        if (!cur || cur.sessionId !== sessionId || inFlight) return;
        inFlight = true;
        try {
          ticks++;
          if (ticks > maxTicks) {
            await cleanup();
            emit({ done: true, reason: "max_ticks" });
            return;
          }
          let parsed: Record<string, unknown> | null = null;
          try {
            const res = await fetch(norm.endpoint, {
              method: norm.method,
              headers: norm.headers,
              body: norm.body,
              credentials: "include"
            });
            parsed = (await safeParseBody(res)) as Record<string, unknown> | null;
            if (!res.ok) {
              await cleanup();
              const detail =
                parsed && typeof parsed === "object"
                  ? [parsed.code, parsed.message ?? parsed.error]
                      .filter((x) => typeof x === "string" || typeof x === "number")
                      .map(String)
                      .join(": ")
                      .slice(0, 240)
                  : "";
              emit({ done: true, reason: "server_error", status: res.status, error: detail || undefined });
              return;
            }
          } catch (err) {
            emit({ done: false, reason: "network_error", error: (err as Error)?.message });
            return;
          }

          const stop = norm.stopConditions ?? {};
          const done =
            parsed?.[stop.completedField ?? "completed"] === true ||
            parsed?.halt === true ||
            (typeof parsed?.[stop.progressField ?? "progress"] === "number" &&
              (parsed[stop.progressField ?? "progress"] as number) >= (stop.questTarget ?? 1));

          if (done) {
            await cleanup();
            emit({ done: true, reason: "completed", ticks, result: parsed });
          } else {
            emit({ done: false, ticks, result: parsed });
          }
        } finally {
          inFlight = false;
        }
      };

      heartbeats.set(id, { intervalId: null, refRuleId, tabId: targetTabId, sessionId });
      await tick();
      const active = heartbeats.get(id);
      if (active && active.sessionId === sessionId) {
        active.intervalId = setInterval(() => {
          void tick();
        }, intervalMs);
      }
      sendResponse({ success: true });
    })();
    return true;
  }

  if (action === ACTIONS.HB_STOP) {
    const questId = (msg as { questId?: string | number }).questId;
    if (questId != null) stopHeartbeat(String(questId));
    sendResponse({ success: true });
    return false;
  }

  return false;
});
