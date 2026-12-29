/*
 * QuestXploit v1.0 — Fetch / XHR / WebSocket header & identify patcher
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { DESKTOP_PROPS, DESKTOP_UA } from "../shared/constants";

export function isMobileEnv(): boolean {
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile|Kiwi/i.test(ua)) return true;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData?.mobile === true) return true;
  return navigator.maxTouchPoints > 0 && matchMedia?.("(pointer: coarse)")?.matches === true;
}

function encodeBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(chunks.join(""));
}

function decodeBase64(raw: string): string {
  const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "===".slice((normalized.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function patchPropsObject(obj: Record<string, unknown>): Record<string, unknown> {
  if (isMobileEnv()) return obj;
  return {
    ...obj,
    os: DESKTOP_PROPS.os,
    browser: DESKTOP_PROPS.browser,
    device: DESKTOP_PROPS.device,
    browser_user_agent: DESKTOP_UA,
    browser_version: DESKTOP_PROPS.browser_version,
    os_version: DESKTOP_PROPS.os_version,
    system_locale: (obj.system_locale as string) || navigator.language || "en-US"
  };
}

function patchSuperProperties(raw: string): string {
  if (!raw || typeof raw !== "string") return raw;
  try {
    const parsed = JSON.parse(decodeBase64(raw)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return raw;
    const patched = patchPropsObject(parsed);
    const keys = [
      "os",
      "browser",
      "device",
      "browser_user_agent",
      "browser_version",
      "os_version",
      "system_locale"
    ];
    if (keys.every((k) => parsed[k] === patched[k])) return raw;
    return encodeBase64(JSON.stringify(patched));
  } catch {
    return raw;
  }
}

function isDiscordUrl(raw: unknown): boolean {
  try {
    const u = new URL(String(raw ?? ""), location.href);
    return /(^|\.)discord\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

function patchHeaders(headers: HeadersInit): HeadersInit | null {
  if (headers instanceof Headers) {
    const val = headers.get("x-super-properties");
    if (!val) return null;
    const patched = patchSuperProperties(val);
    if (patched === val) return null;
    const next = new Headers(headers);
    next.set("X-Super-Properties", patched);
    return next;
  }
  if (Array.isArray(headers)) {
    let changed = false;
    const next = headers.map(([k, v]): [string, string] => {
      if (k.toLowerCase() !== "x-super-properties") return [k, v];
      const patched = patchSuperProperties(v);
      if (patched !== v) changed = true;
      return [k, patched];
    });
    return changed ? next : null;
  }
  const obj = headers as Record<string, string>;
  const key = Object.keys(obj).find((k) => k.toLowerCase() === "x-super-properties");
  if (!key) return null;
  const patched = patchSuperProperties(obj[key]);
  return patched === obj[key] ? null : { ...obj, [key]: patched };
}

export function installInterceptors(): void {
  try {
    // Suppress noisy Discord Sentry/badge errors that don't affect quests
    window.addEventListener(
      "error",
      (ev) => {
        const msg = ev?.message ?? (ev?.error as Error | undefined)?.message;
        if (typeof msg === "string" && (msg.includes("M_ID") || msg.includes("setAppBadge"))) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
      },
      true
    );

    window.addEventListener(
      "unhandledrejection",
      (ev) => {
        const msg = String((ev?.reason as Error)?.message ?? ev?.reason ?? "");
        if (msg.includes("M_ID") || msg.includes("setAppBadge")) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
      },
      true
    );

    // Safe setAppBadge wrapper
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (typeof nav.setAppBadge === "function") {
      const origBadge = nav.setAppBadge.bind(nav);
      nav.setAppBadge = (count?: number) => {
        try {
          if (count == null || Number.isNaN(count) || count < 0) {
            return typeof nav.clearAppBadge === "function"
              ? nav.clearAppBadge().catch(() => {})
              : Promise.resolve();
          }
          return origBadge(Math.floor(count)).catch(() => {});
        } catch {
          return Promise.resolve();
        }
      };
    }

    // Grab clean iframe fetch fallback
    let cleanFetch: typeof fetch | null = null;
    try {
      const frame = document.createElement("iframe");
      frame.style.display = "none";
      (document.head || document.documentElement).appendChild(frame);
      if (typeof frame.contentWindow?.fetch === "function") {
        cleanFetch = frame.contentWindow.fetch.bind(frame.contentWindow);
      }
      frame.remove();
    } catch {
      /* ignore */
    }

    // Patch window.fetch for Discord desktop super-properties
    if (typeof window.fetch === "function") {
      const origFetch = window.fetch;
      window.fetch = async function (...args: Parameters<typeof fetch>) {
        try {
          const url = typeof args[0] === "string" ? args[0] : (args[0] as Request)?.url ?? "";
          if (isDiscordUrl(url)) {
            const init = args[1];
            if (init?.headers) {
              const patched = patchHeaders(init.headers);
              if (patched) args[1] = { ...init, headers: patched };
            } else if (args[0] instanceof Request) {
              const patched = patchHeaders(args[0].headers);
              if (patched) args[0] = new Request(args[0], { headers: patched });
            }
          }
        } catch {
          /* ignore */
        }
        try {
          return await origFetch.apply(this, args);
        } catch (err) {
          if (cleanFetch && String((err as Error)?.message ?? err).includes("M_ID")) {
            return cleanFetch(...args);
          }
          throw err;
        }
      };
    }

    // Patch XHR setRequestHeader
    if (typeof XMLHttpRequest !== "undefined" && XMLHttpRequest.prototype) {
      const origSet = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.setRequestHeader = function (name: string, value: string) {
        try {
          if (name.toLowerCase() === "x-super-properties") value = patchSuperProperties(value);
        } catch {
          /* ignore */
        }
        return origSet.call(this, name, value);
      };
    }

    // Patch WebSocket IDENTIFY payload (op: 2)
    if (typeof WebSocket === "function" && WebSocket.prototype?.send) {
      const origSend = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data: Parameters<WebSocket["send"]>[0]) {
        try {
          if (!isMobileEnv() && typeof data === "string" && data.length < 262_144) {
            const payload = JSON.parse(data) as {
              op?: number;
              d?: { properties?: Record<string, unknown> };
            };
            if (payload?.op === 2 && payload.d?.properties && typeof payload.d.properties === "object") {
              payload.d.properties = patchPropsObject(payload.d.properties);
              data = JSON.stringify(payload);
            }
          }
        } catch {
          /* ignore */
        }
        return origSend.call(this, data);
      };
    }
  } catch {
    /* ignore */
  }
}
