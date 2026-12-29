/*
 * QuestXploit v1.0 — Offscreen audio keep-alive player (Chrome MV3)
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { MSG_SOURCE } from "../shared/constants";
import type { AudioMetadata } from "../shared/types";
import { getWasmCore, type QuestXploitWasm } from "../shared/wasm-core";

let wasmCore: QuestXploitWasm | null = null;
void getWasmCore().then((w) => {
  wasmCore = w;
});

let audioEl: HTMLAudioElement | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryCount = 0;
let stopped = false;
const MAX_RETRIES = 10;

function clampVolume(raw: unknown): number {
  const n = Number(raw);
  if (wasmCore) return wasmCore.clampVolume(n);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.35;
}

function setMetadata(meta?: AudioMetadata): void {
  if (!("mediaSession" in navigator) || !meta) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata(meta);
    navigator.mediaSession.playbackState = audioEl ? "playing" : "none";
  } catch {
    /* ignore */
  }
}

function scheduleRetry(): void {
  if (!audioEl || retryTimer || stopped || retryCount >= MAX_RETRIES) return;
  const delay = Math.min(30_000, 2_000 * 2 ** retryCount);
  retryCount++;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (audioEl && !stopped) {
      audioEl.play().catch(scheduleRetry);
    }
  }, delay);
}

async function startAudio(audioUrl: string, volume?: number, metadata?: AudioMetadata): Promise<boolean> {
  stopped = false;
  const vol = clampVolume(volume);
  if (audioEl) {
    if (audioEl.src !== audioUrl) {
      audioEl.src = audioUrl;
      audioEl.load();
    }
    audioEl.volume = vol;
  } else {
    audioEl = new Audio(audioUrl);
    audioEl.loop = true;
    audioEl.volume = vol;
    audioEl.preload = "auto";
    audioEl.addEventListener("pause", scheduleRetry);
    audioEl.addEventListener("stalled", scheduleRetry);
    audioEl.addEventListener("error", scheduleRetry);
    audioEl.addEventListener("ended", () => {
      if (!stopped) audioEl?.play().catch(scheduleRetry);
    });
  }
  retryCount = 0;
  setMetadata(metadata);
  try {
    await audioEl.play();
    retryCount = 0;
    setMetadata(metadata);
    return true;
  } catch {
    scheduleRetry();
    return false;
  }
}

function stopAudio(): void {
  stopped = true;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  retryCount = 0;
  if (audioEl) {
    audioEl.removeEventListener("pause", scheduleRetry);
    audioEl.removeEventListener("stalled", scheduleRetry);
    audioEl.removeEventListener("error", scheduleRetry);
    audioEl.pause();
    audioEl.removeAttribute("src");
    audioEl.load();
    audioEl = null;
  }
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.playbackState = "none";
      navigator.mediaSession.metadata = null;
    } catch {
      /* ignore */
    }
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const m = msg as {
    target?: string;
    type?: string;
    audioUrl?: string;
    volume?: number;
    metadata?: AudioMetadata;
  };
  if (m?.target !== MSG_SOURCE.OFFSCREEN) return false;

  if (m.type === "start" && m.audioUrl) {
    void startAudio(m.audioUrl, m.volume, m.metadata).then((success) => sendResponse({ success }));
    return true;
  }
  if (m.type === "metadata") {
    setMetadata(m.metadata);
    sendResponse({ success: true });
    return false;
  }
  if (m.type === "volume") {
    if (audioEl) audioEl.volume = clampVolume(m.volume);
    sendResponse({ success: true });
    return false;
  }
  if (m.type === "stop") {
    stopAudio();
    sendResponse({ success: true });
    return false;
  }
  return false;
});
