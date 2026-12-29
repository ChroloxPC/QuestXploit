/*
 * QuestXploit v1.0 — Cross-browser Keep-Alive Audio controller
 * Uses Chrome MV3 offscreen document when available; falls back to in-page audio on Firefox.
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { ACTIONS, MSG_SOURCE, SILENT_WAV_DATA_URL, VERSION } from "../shared/constants";
import type { AudioMetadata } from "../shared/types";
import { isMobileEnv } from "./interceptors";

declare const __QX_FIREFOX_BUILD__: boolean;

export function sendRuntime(message: Record<string, unknown>, timeoutMs = 10_000): Promise<unknown> {
  return new Promise((resolve) => {
    const reqId = `rt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (val: unknown) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onMsg);
      if (timer) clearTimeout(timer);
      resolve(val);
    };

    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== window) return;
      const d = ev.data as { source?: string; type?: string; requestId?: string; response?: unknown };
      if (d?.source === MSG_SOURCE.EXT && d.type === "__qx_runtime_response" && d.requestId === reqId) {
        finish(d.response);
      }
    };

    timer = setTimeout(() => finish({ success: false, error: "Runtime bridge timeout" }), timeoutMs);
    window.addEventListener("message", onMsg);
    window.postMessage(
      { source: MSG_SOURCE.MAIN, type: "__qx_runtime_request", requestId: reqId, message },
      "*"
    );
  });
}

export class KeepAliveAudio {
  private el: HTMLAudioElement | null = null;
  private usingOffscreen = false;
  private muted = false;
  private active = false;

  async init(): Promise<void> {
    try {
      const res = (await sendRuntime({ action: ACTIONS.KEEPALIVE_MUTE_GET })) as {
        keepAliveMuted?: boolean;
      };
      this.muted = Boolean(res?.keepAliveMuted);
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  async toggleMute(): Promise<boolean> {
    this.muted = !this.muted;
    const vol = this.muted ? 0.001 : 0.35;
    if (this.usingOffscreen) {
      await sendRuntime({ action: ACTIONS.AUDIO_VOLUME, volume: vol });
    } else if (this.el) {
      this.el.volume = vol;
    }
    await sendRuntime({ action: ACTIONS.KEEPALIVE_MUTE_SET, muted: this.muted });
    return this.muted;
  }

  async start(meta?: AudioMetadata): Promise<void> {
    if (this.active || isMobileEnv()) return;
    this.active = true;
    const vol = this.muted ? 0.001 : 0.35;
    const metadata: AudioMetadata = meta ?? {
      title: `QuestXploit v${VERSION} | ONLINE`,
      artist: `QuestXploit v${VERSION}`,
      album: "Discord"
    };

    if (!__QX_FIREFOX_BUILD__) {
      try {
        const res = (await sendRuntime({
          action: ACTIONS.AUDIO_START,
          audioUrl: SILENT_WAV_DATA_URL,
          volume: vol,
          metadata
        })) as { success?: boolean };
        if (res?.success) {
          this.usingOffscreen = true;
          return;
        }
      } catch {
        /* fallback to in-page audio */
      }
    }

    // Firefox / fallback in-page silent audio
    this.usingOffscreen = false;
    try {
      this.el = document.createElement("audio");
      this.el.src = SILENT_WAV_DATA_URL;
      this.el.loop = true;
      this.el.volume = vol;
      this.el.preload = "auto";
      this.el.setAttribute("aria-hidden", "true");
      this.el.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-4px;bottom:-4px";
      document.body?.appendChild(this.el);
      await this.el.play().catch(() => {});
    } catch {
      /* ignore */
    }
  }

  async updateMetadata(meta: AudioMetadata): Promise<void> {
    if (!this.active) return;
    if (this.usingOffscreen) {
      await sendRuntime({ action: ACTIONS.AUDIO_METADATA, metadata: meta });
    } else if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata(meta);
        navigator.mediaSession.playbackState = "playing";
      } catch {
        /* ignore */
      }
    }
  }

  async stop(): Promise<void> {
    if (!this.active) return;
    this.active = false;
    if (this.usingOffscreen) {
      this.usingOffscreen = false;
      await sendRuntime({ action: ACTIONS.AUDIO_STOP });
    }
    if (this.el) {
      try {
        this.el.pause();
        this.el.remove();
      } catch {
        /* ignore */
      }
      this.el = null;
    }
  }
}
