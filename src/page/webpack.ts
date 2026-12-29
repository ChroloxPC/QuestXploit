/*
 * QuestXploit v1.0 — Discord Webpack store discovery & quest helpers
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { STORAGE_KEYS, TASK_PRIORITY } from "../shared/constants";
import type { DiscordQuest, DiscordTaskDef, QuestTaskType } from "../shared/types";

export interface DiscordStores {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wpRequire: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  api: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fluxDispatcher: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  questsStore: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  streamingStore: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  runningGameStore: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  channelStore: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  guildChannelStore: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  userStore: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  authStore: any;
}

declare global {
  interface Window {
    webpackChunkdiscord_app?: Array<unknown[]>;
  }
}

function isHttpClient(obj: unknown): boolean {
  if (!obj || typeof obj !== "object") return false;
  const o = obj as Record<string, unknown>;
  try {
    return (
      typeof o.get === "function" &&
      typeof o.post === "function" &&
      o.intl === undefined &&
      o.Messages === undefined &&
      typeof o.t !== "function" &&
      typeof o.getLocale !== "function" &&
      typeof o.setLocale !== "function" &&
      (typeof o.put === "function" || typeof o.patch === "function") &&
      (typeof o.del === "function" || typeof o.delete === "function")
    );
  } catch {
    return false;
  }
}

function isFluxDispatcher(obj: unknown): boolean {
  if (!obj || typeof obj !== "object") return false;
  try {
    const proto = Object.getPrototypeOf(obj);
    return !!proto && proto !== Object.prototype && typeof proto.flushWaitQueue === "function";
  } catch {
    return false;
  }
}

function isSnowflake(val: unknown): val is string {
  return typeof val === "string" && /^[0-9]{17,20}$/.test(val);
}

export async function waitForDiscordStores(maxAttempts = 80): Promise<DiscordStores> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const chunk = window.webpackChunkdiscord_app;
      if (chunk && Array.isArray(chunk)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let wpRequire: any = null;
        chunk.push([[Symbol()], {}, (req: unknown) => (wpRequire = req)]);
        chunk.pop();

        if (wpRequire?.c && Object.keys(wpRequire.c).length >= 50) {
          const stores = extractStores(wpRequire);
          if (stores.questsStore && stores.fluxDispatcher && stores.api) {
            return stores;
          }
        }
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Discord webpack stores unavailable after timeout");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractStores(wpRequire: any): DiscordStores {
  const s: DiscordStores = {
    wpRequire,
    api: null,
    fluxDispatcher: null,
    questsStore: null,
    streamingStore: null,
    runningGameStore: null,
    channelStore: null,
    guildChannelStore: null,
    userStore: null,
    authStore: null
  };

  const modules = wpRequire.c;
  for (const id in modules) {
    const exp = modules[id]?.exports;
    if (!exp) continue;

    if (!s.api) {
      if (exp.Bo && isHttpClient(exp.Bo)) s.api = exp.Bo;
      else if (exp.HTTP && isHttpClient(exp.HTTP)) s.api = exp.HTTP;
      else if (typeof exp.Bo?.get === "function" && typeof exp.Bo?.post === "function") s.api = exp.Bo;
      else if (typeof exp.HTTP?.get === "function" && typeof exp.HTTP?.post === "function") s.api = exp.HTTP;
    }

    if (!s.fluxDispatcher) {
      if (exp.h?.__proto__?.flushWaitQueue || isFluxDispatcher(exp.h)) s.fluxDispatcher = exp.h;
      else if (isFluxDispatcher(exp.default)) s.fluxDispatcher = exp.default;
      else if (isFluxDispatcher(exp.Z)) s.fluxDispatcher = exp.Z;
      else if (isFluxDispatcher(exp)) s.fluxDispatcher = exp;
    }

    if (!s.questsStore && exp.A?.__proto__?.getQuest) s.questsStore = exp.A;
    if (!s.streamingStore && exp.A?.__proto__?.getStreamerActiveStreamMetadata) s.streamingStore = exp.A;
    if (!s.runningGameStore && exp.Ay?.getRunningGames) s.runningGameStore = exp.Ay;
    if (!s.channelStore && (exp.A?.__proto__?.getAllThreadsForParent || exp.A?.__proto__?.getChannel)) {
      s.channelStore = exp.A;
    }
    if (!s.guildChannelStore && exp.Ay?.getSFWDefaultChannel) s.guildChannelStore = exp.Ay;
    if (!s.userStore && exp.default?.__proto__?.getCurrentUser) s.userStore = exp.default;
    if (!s.authStore && exp.default?.__proto__?.getToken) s.authStore = exp.default;

    const candidates = [exp.A, exp.Ay, exp.Z, exp.ZP, exp.default, exp.Bo, exp.h, exp];
    for (const c of candidates) {
      if (!c || typeof c !== "object") continue;
      const proto = Object.getPrototypeOf(c);
      if (proto && proto !== Object.prototype) {
        if (!s.questsStore && typeof proto.getQuest === "function") s.questsStore = c;
        if (!s.streamingStore && typeof proto.getStreamerActiveStreamMetadata === "function") s.streamingStore = c;
        if (!s.runningGameStore && typeof proto.getRunningGames === "function") s.runningGameStore = c;
        if (!s.channelStore && (typeof proto.getAllThreadsForParent === "function" || typeof proto.getChannel === "function")) {
          s.channelStore = c;
        }
        if (!s.guildChannelStore && typeof proto.getSFWDefaultChannel === "function") s.guildChannelStore = c;
        if (!s.userStore && typeof proto.getCurrentUser === "function") s.userStore = c;
        if (!s.authStore && typeof proto.getToken === "function") s.authStore = c;
      } else {
        if (!s.runningGameStore && typeof c.getRunningGames === "function") s.runningGameStore = c;
        if (!s.guildChannelStore && typeof c.getSFWDefaultChannel === "function") s.guildChannelStore = c;
      }
    }

    if (
      s.api &&
      s.fluxDispatcher &&
      s.questsStore &&
      s.streamingStore &&
      s.runningGameStore &&
      s.channelStore &&
      s.guildChannelStore &&
      s.userStore &&
      s.authStore
    ) {
      break;
    }
  }

  return s;
}

export function resolveCurrentUserId(stores: DiscordStores): string | null {
  try {
    const user = stores.userStore?.getCurrentUser?.();
    if (user?.id != null && isSnowflake(String(user.id))) {
      const id = String(user.id);
      try {
        localStorage.setItem(STORAGE_KEYS.USER_ID_CACHE, id);
      } catch {
        /* ignore */
      }
      return id;
    }
  } catch {
    /* ignore */
  }
  try {
    const cached = localStorage.getItem(STORAGE_KEYS.USER_ID_CACHE)?.trim();
    if (cached && isSnowflake(cached)) return cached;
  } catch {
    /* ignore */
  }
  return null;
}

export function findFunctionsBySource(wpRequire: { c?: Record<string, { exports?: unknown }> }, needles: string[]): Array<(...args: unknown[]) => unknown> {
  const seen = new Set<unknown>();
  const out: Array<(...args: unknown[]) => unknown> = [];
  const walk = (node: unknown, depth = 0) => {
    if (!node || depth > 4 || seen.has(node)) return;
    if (typeof node !== "object" && typeof node !== "function") return;
    seen.add(node);
    try {
      if (typeof node === "function") {
        const src = node.toString();
        if (needles.every((n) => src.includes(n))) out.push(node as (...args: unknown[]) => unknown);
      }
      if (typeof node === "object") {
        const rec = node as Record<string, unknown>;
        for (const v of [rec.exports, rec.default, ...Object.values(rec)]) {
          if (v && v !== node) walk(v, depth + 1);
        }
      }
    } catch {
      /* ignore */
    }
  };
  for (const mod of Object.values(wpRequire.c ?? {})) walk(mod);
  return out;
}

export async function resolveActivityReferrer(stores: DiscordStores, appId: string): Promise<string> {
  const fallback = `https://${appId}.discordsays.com/?instance_id=example-cl-instance&platform=desktop`;
  try {
    const url = new URL(`https://${appId}.discordsays.com/`);
    url.searchParams.set("instance_id", "example-cl-instance");
    url.searchParams.set("platform", "desktop");
    const resolvers = findFunctionsBySource(stores.wpRequire, [".expiresAt>", ".ticket;"]);
    if (resolvers.length === 0) return fallback;

    const extractTicket = (val: unknown, depth = 0): string => {
      if (typeof val === "string") return val.trim();
      if (!val || typeof val !== "object" || depth > 2) return "";
      const o = val as Record<string, unknown>;
      for (const k of ["ticket", "proxyTicket", "proxy_ticket"]) {
        if (typeof o[k] === "string" && (o[k] as string).trim()) return (o[k] as string).trim();
      }
      for (const k of ["data", "body", "result"]) {
        const inner = extractTicket(o[k], depth + 1);
        if (inner) return inner;
      }
      return "";
    };

    for (const args of [[appId], [{ applicationId: appId }]]) {
      for (const fn of resolvers) {
        try {
          const ticket = extractTicket(await fn(...args));
          if (ticket) {
            url.searchParams.set("discord_proxy_ticket", ticket);
            return url.toString();
          }
        } catch {
          /* try next */
        }
      }
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/* -------------------------------------------------------------------------- */
/* Quest normalization & status helpers                                       */
/* -------------------------------------------------------------------------- */

export function normalizeQuest(raw: DiscordQuest): DiscordQuest {
  if (!raw || typeof raw !== "object") return raw;
  if (!raw.config) {
    raw.config = {
      id: raw.id,
      expiresAt: raw.expires_at ?? raw.expiresAt,
      taskConfig: raw.task_config_v2 ?? raw.task_config,
      taskConfigV2: raw.task_config_v2 ?? raw.task_config,
      messages: raw.messages as NonNullable<DiscordQuest["config"]>["messages"],
      applicationId: raw.application?.id,
      application: raw.application
    };
  }
  const cfg = raw.config;
  if (!cfg.id && raw.id) cfg.id = raw.id;
  if (!cfg.expiresAt && cfg.expires_at) cfg.expiresAt = cfg.expires_at;
  if (!cfg.taskConfig) cfg.taskConfig = cfg.task_config_v2 ?? cfg.task_config ?? cfg.taskConfigV2;
  if (!cfg.messages) cfg.messages = {};

  const questName =
    cfg.messages.questName ?? cfg.messages.quest_name ?? cfg.messages.gameTitle ?? cfg.messages.game_title ?? raw.id ?? "Quest";
  const gameTitle =
    cfg.messages.gameTitle ?? cfg.messages.game_title ?? cfg.messages.questName ?? cfg.messages.quest_name ?? "Discord";
  cfg.messages.questName = String(questName);
  cfg.messages.gameTitle = String(gameTitle);

  if (!raw.userStatus && raw.user_status) {
    raw.userStatus = {
      enrolledAt: raw.user_status.enrolled_at ?? null,
      completedAt: raw.user_status.completed_at ?? null,
      claimedAt: raw.user_status.claimed_at ?? null,
      progress: raw.user_status.progress ?? {}
    };
  }
  return raw;
}

export function getTaskConfig(q: DiscordQuest): { tasks?: Record<string, DiscordTaskDef> } | undefined {
  return q.config?.taskConfig ?? q.config?.taskConfigV2 ?? q.config?.task_config_v2 ?? q.config?.task_config;
}

export function pickTaskType(q: DiscordQuest): QuestTaskType | null {
  const tasks = getTaskConfig(q)?.tasks;
  if (!tasks) return null;
  for (const t of TASK_PRIORITY) {
    if (tasks[t] != null) return t;
  }
  return null;
}

export function isEnrolled(q: DiscordQuest): boolean {
  return Boolean(q?.userStatus?.enrolledAt ?? q?.user_status?.enrolled_at);
}

export function isExpired(q: DiscordQuest): boolean {
  const exp = q?.config?.expiresAt ?? q?.config?.expires_at ?? q?.expiresAt ?? q?.expires_at;
  if (!exp) return false;
  const ms = new Date(exp).getTime();
  return Number.isFinite(ms) && ms <= Date.now();
}

export function isCompleted(q: DiscordQuest): boolean {
  if (!q) return false;
  if (
    q.userStatus?.completedAt ||
    q.user_status?.completed_at ||
    q.userStatus?.claimedAt ||
    q.user_status?.claimed_at
  ) {
    return true;
  }
  const tasks = getTaskConfig(q)?.tasks;
  if (!tasks) return false;
  for (const k of Object.keys(tasks)) {
    const target = tasks[k]?.target ?? 0;
    const val = q.userStatus?.progress?.[k]?.value ?? q.user_status?.progress?.[k]?.value ?? 0;
    if (target > 0 && val >= target) return true;
  }
  return false;
}

export function buildEnrollPayload(q: DiscordQuest): Record<string, unknown> {
  const isVideo = Boolean(
    q.features?.includes(44) || q.task_config_v2?.tasks?.WATCH_VIDEO || !q.config?.applicationId
  );
  const body: Record<string, unknown> = {
    location: isVideo ? 12 : 11,
    is_targeted: false,
    metadata_sealed: null
  };
  const sealed =
    q.traffic_metadata_sealed ??
    q.user_status?.traffic_metadata_sealed ??
    q.userStatus?.traffic_metadata_sealed;
  if (sealed && sealed.length > 10) body.traffic_metadata_sealed = sealed;
  return body;
}
