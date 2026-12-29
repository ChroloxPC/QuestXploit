/*
 * QuestXploit v1.0 — Tactical Terminal Popup Controller
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { ACTIONS, MSG_SOURCE, QUEST_HOME_URLS, VERSION } from "../shared/constants";
import type { PopupSnapshot } from "../shared/types";
import { getWasmCore } from "../shared/wasm-core";

const ext = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const verTag = byId("verTag");
const nodeBadge = byId("nodeBadge");
const statusOffline = byId("statusOffline");
const statusOnline = byId("statusOnline");
const hostVal = byId("hostVal");
const activeVal = byId("activeVal");
const mAct = byId("mAct");
const mQue = byId("mQue");
const mDon = byId("mDon");
const mErr = byId("mErr");
const btnOpen = byId<HTMLButtonElement>("btnOpen");
const btnScan = byId<HTMLButtonElement>("btnScan");
const btnEnroll = byId<HTMLButtonElement>("btnEnroll");
const btnMode = byId<HTMLButtonElement>("btnMode");
const btnFocus = byId<HTMLButtonElement>("btnFocus");
const msgLine = byId("msgLine");
const wasmTag = byId("wasmTag");

void getWasmCore().then((w) => {
  wasmTag.textContent = w ? `RUST/WASM v${w.version()}` : "JS FALLBACK";
});

let activeTabId: number | null = null;
let activeWindowId: number | null = null;
let currentMode = true;

try {
  const v = ext.runtime.getManifest?.()?.version ?? VERSION;
  verTag.textContent = `v${v}`;
} catch {
  verTag.textContent = `v${VERSION}`;
}

function setMsg(text: string): void {
  msgLine.textContent = text;
}

async function findQuestTab(): Promise<chrome.tabs.Tab | null> {
  return new Promise((resolve) => {
    ext.tabs.query({ url: QUEST_HOME_URLS }, (tabs) => {
      if (ext.runtime.lastError || !tabs?.length) return resolve(null);
      resolve(tabs.find((t) => t.active) ?? tabs[0]);
    });
  });
}

async function sendToTab(action: string, extra?: Record<string, unknown>): Promise<PopupSnapshot | null> {
  if (activeTabId == null) return null;
  return new Promise((resolve) => {
    try {
      ext.tabs.sendMessage(
        activeTabId!,
        { source: MSG_SOURCE.POPUP, action, ...extra },
        (reply) => {
          if (ext.runtime.lastError) return resolve(null);
          resolve((reply as PopupSnapshot) ?? null);
        }
      );
    } catch {
      resolve(null);
    }
  });
}

function applySnapshot(snap: PopupSnapshot | null): void {
  if (!snap?.ok) {
    activeVal.textContent = "WAIT";
    setMsg("DECK BOOTING — reload Discord tab if idle");
    return;
  }
  currentMode = snap.sequentialMode;
  mAct.textContent = String(snap.counts.active);
  mQue.textContent = String(snap.counts.queued);
  mDon.textContent = String(snap.counts.completed);
  mErr.textContent = String(snap.counts.failed);
  btnMode.textContent = `MODE: ${snap.sequentialMode ? "SEQ" : "PAR"}`;
  btnEnroll.textContent =
    snap.unenrolledCount > 0 ? `ENROLL (${snap.unenrolledCount})` : "ENROLL ALL";
  activeVal.textContent = snap.activeTitle
    ? `${snap.activeProgress ?? ""} ${snap.activeTitle}`.trim()
    : "IDLE";
  setMsg(`SYNC OK :: ${snap.counts.active} ACT / ${snap.counts.queued} QUE / ${snap.counts.completed} DON`);
}

async function refresh(): Promise<void> {
  const tab = await findQuestTab();
  if (!tab?.id) {
    activeTabId = null;
    activeWindowId = null;
    statusOnline.hidden = true;
    statusOffline.hidden = false;
    nodeBadge.textContent = "OFFLINE";
    nodeBadge.className = "node-badge is-off";
    setMsg("NO QUESTS TAB DETECTED");
    return;
  }

  activeTabId = tab.id;
  activeWindowId = tab.windowId ?? null;
  try {
    hostVal.textContent = new URL(tab.url ?? "").hostname || "discord.com";
  } catch {
    hostVal.textContent = "discord.com";
  }

  statusOffline.hidden = true;
  statusOnline.hidden = false;
  nodeBadge.textContent = "ONLINE";
  nodeBadge.className = "node-badge is-on";

  const snap = await sendToTab(ACTIONS.POPUP_FETCH);
  applySnapshot(snap);
}

async function openQuests(): Promise<void> {
  setMsg("OPENING DISCORD QUESTS...");
  try {
    const res = (await ext.runtime.sendMessage({ action: ACTIONS.OPEN_QUEST_HOME })) as {
      ok?: boolean;
    };
    if (res?.ok) return;
  } catch {
    /* fallback */
  }
  await ext.tabs.create({ url: "https://discord.com/app", active: true });
}

btnOpen.addEventListener("click", () => void openQuests());

btnFocus.addEventListener("click", async () => {
  if (activeTabId != null) {
    try {
      if (activeWindowId != null) await ext.windows.update(activeWindowId, { focused: true });
      await ext.tabs.update(activeTabId, { active: true });
      return;
    } catch {
      /* fallback */
    }
  }
  await openQuests();
});

btnScan.addEventListener("click", async () => {
  btnScan.disabled = true;
  setMsg("SCANNING /quests/@me...");
  try {
    const snap = await sendToTab(ACTIONS.POPUP_SCAN);
    applySnapshot(snap);
  } finally {
    btnScan.disabled = false;
  }
});

btnEnroll.addEventListener("click", async () => {
  btnEnroll.disabled = true;
  setMsg("ENROLLING AVAILABLE QUESTS...");
  try {
    const snap = await sendToTab(ACTIONS.POPUP_ENROLL_ALL);
    applySnapshot(snap);
  } finally {
    btnEnroll.disabled = false;
  }
});

btnMode.addEventListener("click", async () => {
  btnMode.disabled = true;
  try {
    const snap = await sendToTab(ACTIONS.POPUP_SET_MODE, { sequentialMode: !currentMode });
    applySnapshot(snap);
  } finally {
    btnMode.disabled = false;
  }
});

void refresh();
window.addEventListener("focus", () => void refresh());
