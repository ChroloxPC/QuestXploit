/*
 * QuestXploit v1.0 — MAIN-world entry point
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { ACTIONS, MSG_SOURCE } from "../shared/constants";
import { installInterceptors } from "./interceptors";
import { attachNavListener } from "./nav";
import { QuestEngine } from "./runner";
import { CyberDeckUI } from "./ui";
import { waitForDiscordStores } from "./webpack";

declare global {
  interface Window {
    __qx_injected?: boolean;
    __QuestXploit_running?: boolean;
    __qxPopupHandlerAttached?: boolean;
    getCurrentUserId?: () => string | null;
  }
}

(() => {
  if (window.__qx_injected) return;
  window.__qx_injected = true;

  // 1. Patch fetch / XHR / WebSocket immediately at document_start
  installInterceptors();

  // 2. Attach SPA navigation listener
  attachNavListener();

  // 3. Wait for Discord webpack stores & boot QuestEngine + CyberDeck HUD (bounded retries)
  async function boot(attempt = 1): Promise<void> {
    if (window.__QuestXploit_running) return;
    try {
      const stores = await waitForDiscordStores(80);
      window.__QuestXploit_running = true;

      const engine = new QuestEngine(stores);
      window.getCurrentUserId = () => engine.userId;

      const ui = new CyberDeckUI(engine);
      ui.mount();

      await engine.init();

      // Bridge Popup -> Engine live commands
      if (!window.__qxPopupHandlerAttached) {
        window.__qxPopupHandlerAttached = true;
        window.addEventListener("message", (ev) => {
          if (ev.source !== window) return;
          const data = ev.data as {
            source?: string;
            type?: string;
            requestId?: string;
            payload?: { action?: string; sequentialMode?: boolean };
          };
          if (data?.source !== MSG_SOURCE.EXT || data.type !== "__qx_popup_request") return;

          const reqId = data.requestId;
          const act = data.payload?.action;

          void (async () => {
            let reply: unknown = { ok: false, error: "Unknown command" };
            try {
              if (act === ACTIONS.POPUP_FETCH) {
                reply = engine.getSnapshot();
              } else if (act === ACTIONS.POPUP_SCAN) {
                const added = await engine.scan(true);
                reply = { ...engine.getSnapshot(), added };
              } else if (act === ACTIONS.POPUP_ENROLL_ALL) {
                const res = await engine.enrollAll();
                reply = { ...engine.getSnapshot(), enrolled: res.enrolled, rateLimited: res.rateLimited };
              } else if (act === ACTIONS.POPUP_SET_MODE) {
                await engine.setSequentialMode(Boolean(data.payload?.sequentialMode));
                reply = engine.getSnapshot();
              }
            } catch (err) {
              reply = { ok: false, error: String((err as Error)?.message ?? err) };
            }
            window.postMessage(
              { source: MSG_SOURCE.MAIN, type: "__qx_popup_response", requestId: reqId, payload: reply },
              "*"
            );
          })();
        });
      }
    } catch (err) {
      window.__QuestXploit_running = false;
      console.error("[QuestXploit] Boot error:", err);
      if (attempt < 5) {
        setTimeout(() => void boot(attempt + 1), 2_000 * attempt);
      } else {
        console.error("[QuestXploit] Max boot retries reached.");
      }
    }
  }

  void boot();
})();
