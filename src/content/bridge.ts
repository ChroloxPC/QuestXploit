/*
 * QuestXploit v1.0 — Isolated-world content script bridge
 * Bridges messages between MAIN world (qx.js), Popup, and Background (sw.js).
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { ACTIONS, ALLOWED_PAGE_ACTIONS, MSG_SOURCE, VERSION } from "../shared/constants";

declare global {
  interface Window {
    __qx_cs_injected?: boolean;
  }
}

const ext = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome;

(() => {
  if (window.__qx_cs_injected) return;
  window.__qx_cs_injected = true;

  try {
    if (ext?.runtime?.getURL) {
      document.documentElement.dataset.qxExtensionUrl = ext.runtime.getURL("");
      const ver = ext.runtime.getManifest?.()?.version || VERSION;
      document.documentElement.dataset.qxVersion = ver;
    }
  } catch {
    /* ignore */
  }

  function sendWithRetry(
    message: Record<string, unknown>,
    retries = 3
  ): Promise<unknown> {
    return new Promise((resolve) => {
      const attempt = (n: number) => {
        try {
          ext.runtime.sendMessage(message, (res) => {
            const err = ext.runtime.lastError;
            if (err && n < retries) {
              setTimeout(() => attempt(n + 1), 150 + n * 200);
              return;
            }
            resolve(err ? { success: false, ok: false, error: err.message || String(err) } : res ?? null);
          });
        } catch (err) {
          if (n < retries) {
            setTimeout(() => attempt(n + 1), 150 + n * 200);
            return;
          }
          resolve({ success: false, ok: false, error: String((err as Error)?.message ?? err) });
        }
      };
      attempt(0);
    });
  }

  /* MAIN world -> Background requests */
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data as {
      source?: string;
      type?: string;
      requestId?: string;
      message?: Record<string, unknown>;
    } | null;
    if (
      !data ||
      data.source !== MSG_SOURCE.MAIN ||
      data.type !== "__qx_runtime_request" ||
      typeof data.requestId !== "string" ||
      !data.message ||
      typeof data.message.action !== "string" ||
      !ALLOWED_PAGE_ACTIONS.has(data.message.action)
    ) {
      return;
    }

    const reqId = data.requestId;
    const maxRetries = data.message.action === ACTIONS.EXCHANGE_ACF ? 2 : 3;
    void sendWithRetry(data.message, maxRetries).then((response) => {
      window.postMessage(
        {
          source: MSG_SOURCE.EXT,
          type: "__qx_runtime_response",
          requestId: reqId,
          response
        },
        "*"
      );
    });
  });

  /* Background -> MAIN world navigation helper */
  function navigateToQuestHome(timeoutMs = 16_000): Promise<{ ok: boolean; error?: string }> {
    if (window.location.pathname.includes("/quest-home")) {
      return Promise.resolve({ ok: true });
    }
    return new Promise((resolve) => {
      const reqId = `nav_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const finish = (payload: { ok: boolean; error?: string }) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMsg);
        if (timer) clearTimeout(timer);
        resolve(payload);
      };

      const onMsg = (ev: MessageEvent) => {
        if (ev.source !== window) return;
        const d = ev.data as { source?: string; type?: string; requestId?: string; payload?: { ok: boolean; error?: string } };
        if (
          d?.source === MSG_SOURCE.MAIN &&
          d.type === "__qx_navigate_quest_home_response" &&
          d.requestId === reqId
        ) {
          finish(d.payload ?? { ok: false });
        }
      };

      timer = setTimeout(() => finish({ ok: false, error: "Navigation timed out" }), timeoutMs);
      window.addEventListener("message", onMsg);
      window.postMessage(
        { source: MSG_SOURCE.EXT, type: "__qx_navigate_quest_home", requestId: reqId },
        "*"
      );
    });
  }

  /* Background / Popup -> content script -> MAIN world */
  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const payload = msg as { action?: string; source?: string };
    if (payload?.action === ACTIONS.CLICK_QUESTS_NAV) {
      void navigateToQuestHome().then(sendResponse);
      return true;
    }
    if (payload?.action === ACTIONS.HB_TICK) {
      window.postMessage({ source: MSG_SOURCE.EXT, type: ACTIONS.HB_TICK, detail: msg }, "*");
      return false;
    }
    if (payload?.source === MSG_SOURCE.POPUP) {
      const reqId = `pop_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const finish = (out: unknown) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMsg);
        if (timer) clearTimeout(timer);
        sendResponse(out);
      };

      const onMsg = (ev: MessageEvent) => {
        if (ev.source !== window) return;
        const d = ev.data as { source?: string; type?: string; requestId?: string; payload?: unknown };
        if (
          d?.source === MSG_SOURCE.MAIN &&
          d.type === "__qx_popup_response" &&
          d.requestId === reqId
        ) {
          finish(d.payload ?? { ok: false, error: "Empty response" });
        }
      };

      timer = setTimeout(() => finish({ ok: false, error: "Discord tab timed out" }), 4_000);
      window.addEventListener("message", onMsg);
      window.postMessage(
        { source: MSG_SOURCE.EXT, type: "__qx_popup_request", requestId: reqId, payload: msg },
        "*"
      );
      return true;
    }
    return false;
  });
})();
