/*
 * QuestXploit v1.0 — Discord SPA /quest-home navigation helper
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { MSG_SOURCE } from "../shared/constants";

function findTransitionTo(): ((path: string) => void) | null {
  try {
    const chunk = window.webpackChunkdiscord_app;
    if (!chunk) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let req: any = null;
    chunk.push([[Symbol()], {}, (r: unknown) => (req = r)]);
    chunk.pop();
    if (!req?.c) return null;
    for (const id in req.c) {
      const exp = req.c[id]?.exports;
      if (!exp) continue;
      for (const c of [exp, exp.A, exp.default, exp.Z, exp.Bo]) {
        if (
          c &&
          typeof c.transitionTo === "function" &&
          (typeof c.replaceWith === "function" || typeof c.getHistory === "function")
        ) {
          return c.transitionTo.bind(c);
        }
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

function clickReactElement(el: Element | null): boolean {
  let node: Element | null = el;
  for (let i = 0; i < 3 && node; i++) {
    try {
      const propsKey = Object.keys(node).find((k) => k.startsWith("__reactProps$"));
      const onClick = propsKey
        ? (node as unknown as Record<string, { onClick?: (e: unknown) => void }>)[propsKey]?.onClick
        : undefined;
      if (typeof onClick === "function") {
        const nativeEvent = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          view: window,
          button: 0,
          buttons: 1
        });
        onClick({
          preventDefault() {},
          stopPropagation() {},
          persist() {},
          isDefaultPrevented: () => false,
          isPropagationStopped: () => false,
          nativeEvent,
          currentTarget: node,
          target: el,
          type: "click",
          button: 0,
          which: 1,
          buttons: 1,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          altKey: false
        });
        return true;
      }
    } catch {
      /* ignore */
    }
    node = node.parentElement;
  }
  return false;
}

export function navigateToQuestHome(timeoutMs = 15_000): Promise<{ ok: boolean; error?: string }> {
  if (window.location.pathname.includes("/quest-home")) {
    return Promise.resolve({ ok: true });
  }
  return new Promise((resolve) => {
    let done = false;
    let clicked = false;
    let homeClicked = false;
    let obs: MutationObserver | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (res: { ok: boolean; error?: string }) => {
      if (done) return;
      done = true;
      obs?.disconnect();
      if (interval) clearInterval(interval);
      if (timer) clearTimeout(timer);
      resolve(res);
    };

    const tryNav = () => {
      if (window.location.pathname.includes("/quest-home")) return finish({ ok: true });
      if (clicked) return;
      const btn = document.querySelector('a[href="/quest-home"], a[data-list-item-id$="___quests"]');
      if (btn && clickReactElement(btn)) {
        clicked = true;
        setTimeout(() => {
          if (!window.location.pathname.includes("/quest-home")) {
            findTransitionTo()?.("/quest-home");
          }
          finish({ ok: true });
        }, 300);
        return;
      }
      if (
        !homeClicked &&
        window.location.pathname.startsWith("/channels/") &&
        !window.location.pathname.startsWith("/channels/@me")
      ) {
        const home = document.querySelector('[data-list-item-id="guildsnav___home"], a[href="/channels/@me"]');
        if (home && clickReactElement(home)) homeClicked = true;
      }
    };

    tryNav();
    if (!done) {
      obs = new MutationObserver(tryNav);
      obs.observe(document.documentElement || document, { childList: true, subtree: true });
      interval = setInterval(tryNav, 250);
      timer = setTimeout(() => {
        if (!window.location.pathname.includes("/quest-home")) {
          const transitionTo = findTransitionTo();
          if (transitionTo) {
            try {
              transitionTo("/quest-home");
              finish({ ok: true });
              return;
            } catch {
              /* fall through */
            }
          }
        }
        finish({ ok: false, error: "Quests sidebar button not ready" });
      }, timeoutMs);
    }
  });
}

export function attachNavListener(): void {
  const win = window as Window & { __qxNavHandlerAttached?: boolean };
  if (win.__qxNavHandlerAttached) return;
  win.__qxNavHandlerAttached = true;

  window.addEventListener("message", (ev) => {
    if (ev.source !== window) return;
    const d = ev.data as { source?: string; type?: string; requestId?: string };
    if (d?.source === MSG_SOURCE.EXT && d.type === "__qx_navigate_quest_home") {
      void navigateToQuestHome().then((payload) => {
        window.postMessage(
          {
            source: MSG_SOURCE.MAIN,
            type: "__qx_navigate_quest_home_response",
            requestId: d.requestId,
            payload
          },
          "*"
        );
      });
    }
  });
}
