/*
 * QuestXploit v1.0 — Tactical Terminal / Cyber Deck HUD Controller
 * Safe DOM rendering (no unsafe HTML injection), live ticker, command strip,
 * QUEUE / LOG / REGIONS panes, and subtle Discord quest card outlines.
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import { ACTIONS, REPO_URL, VERSION } from "../shared/constants";
import type { QuestEntry } from "../shared/types";
import { sendRuntime } from "./audio";
import { flagAssetUrl, REGIONS, US_STATES } from "./regions";
import type { QuestEngine } from "./runner";

function iconAssetUrl(name: string): string {
  const base = document.documentElement.dataset?.qxExtensionUrl ?? "";
  return base ? `${base}assets/icons/${name}` : "";
}

type TabId = "queue" | "log" | "regions";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function asciiBar(done: number, total: number, width = 10): string {
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const filled = Math.round(ratio * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

export class CyberDeckUI {
  private readonly engine: QuestEngine;
  private root: HTMLDivElement | null = null;
  private tickerEl: HTMLSpanElement | null = null;
  private livePill: HTMLSpanElement | null = null;
  private chevronEl: HTMLSpanElement | null = null;
  private metricEls: Record<"act" | "que" | "don" | "err", HTMLSpanElement> | null = null;
  private paneEl: HTMLDivElement | null = null;
  private modeBtn: HTMLButtonElement | null = null;
  private muteBtn: HTMLButtonElement | null = null;
  private enrollBtn: HTMLButtonElement | null = null;
  private tabButtons = new Map<TabId, HTMLButtonElement>();

  private collapsed = false;
  private activeTab: TabId = "queue";
  private regionQuery = "";
  private wasmBadgeEl: HTMLSpanElement | null = null;
  private regionCache: Array<{ code: string; name: string; kind: "country" | "state" }> | null = null;
  private regionReqSeq = 0;
  private unsub: (() => void) | null = null;

  constructor(engine: QuestEngine) {
    this.engine = engine;
  }

  mount(): void {
    if (document.getElementById("qx-deck")) return;
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", () => this.mount(), { once: true });
      return;
    }

    const root = el("div");
    root.id = "qx-deck";
    this.root = root;

    /* ---- Ticker Bar ---- */
    const bar = el("div", "qx-bar");
    const logoUrl = iconAssetUrl("icon32.png");
    if (logoUrl) {
      const logo = el("img", "qx-bar-logo");
      logo.src = logoUrl;
      logo.alt = "QX";
      logo.width = 16;
      logo.height = 16;
      bar.append(logo);
    }
    const prompt = el("span", "qx-prompt");
    prompt.append("QX>", el("span", "qx-cursor"));
    const ticker = el("span", "qx-ticker", "IDLE :: awaiting quest telemetry");
    this.tickerEl = ticker;
    const livePill = el("span", "qx-bar-pill", "IDLE");
    this.livePill = livePill;
    const chevron = el("span", "qx-chevron", "▼");
    this.chevronEl = chevron;
    bar.append(prompt, ticker, livePill, chevron);
    bar.addEventListener("click", () => this.toggleCollapse());

    /* ---- Drawer ---- */
    const drawer = el("div", "qx-drawer");

    // Metrics
    const metrics = el("div", "qx-metrics");
    const makeMetric = (k: string, cls: string) => {
      const box = el("div", "qx-metric");
      const val = el("span", `qx-metric-v ${cls}`, "0");
      box.append(el("span", "qx-metric-k", k), val);
      metrics.append(box);
      return val;
    };
    this.metricEls = {
      act: makeMetric("ACT", "is-act"),
      que: makeMetric("QUE", "is-que"),
      don: makeMetric("DON", "is-don"),
      err: makeMetric("ERR", "is-err")
    };

    // Commands
    const cmds = el("div", "qx-cmds");
    const scanBtn = el("button", "qx-cmd is-accent", "SCAN");
    scanBtn.type = "button";
    scanBtn.addEventListener("click", () => void this.engine.scan(true));

    const enrollBtn = el("button", "qx-cmd", "ENROLL");
    enrollBtn.type = "button";
    enrollBtn.addEventListener("click", () => void this.engine.enrollAll());
    this.enrollBtn = enrollBtn;

    const modeBtn = el("button", "qx-cmd", "SEQ");
    modeBtn.type = "button";
    modeBtn.addEventListener("click", () =>
      void this.engine.setSequentialMode(!this.engine.sequentialMode)
    );
    this.modeBtn = modeBtn;

    const muteBtn = el("button", "qx-cmd", "AUD:ON");
    muteBtn.type = "button";
    muteBtn.addEventListener("click", () => {
      void this.engine.audio.toggleMute().then(() => this.render());
    });
    this.muteBtn = muteBtn;

    const resetBtn = el("button", "qx-cmd is-warn", "RESET");
    resetBtn.type = "button";
    resetBtn.addEventListener("click", () => void this.engine.resetAll());

    cmds.append(scanBtn, enrollBtn, modeBtn, muteBtn, resetBtn);

    // Tabs
    const tabs = el("div", "qx-tabs");
    for (const [id, label] of [
      ["queue", "QUEUE"],
      ["log", "LOG"],
      ["regions", "REGIONS"]
    ] as Array<[TabId, string]>) {
      const btn = el("button", "qx-tab", label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        this.activeTab = id;
        this.render();
      });
      this.tabButtons.set(id, btn);
      tabs.append(btn);
    }

    // Pane
    const pane = el("div", "qx-pane");
    this.paneEl = pane;

    // Footer
    const foot = el("div", "qx-foot");
    const left = el("span", "", `QUESTXPLOIT v${VERSION}`);
    this.wasmBadgeEl = left;
    const right = el("a", "", "CHROLO // GITHUB");
    right.href = REPO_URL;
    right.target = "_blank";
    right.rel = "noopener noreferrer";
    foot.append(left, right);

    void sendRuntime({ action: ACTIONS.WASM_STATUS }).then((res) => {
      const r = res as { ok?: boolean; version?: string | null };
      if (this.wasmBadgeEl) {
        this.wasmBadgeEl.textContent = r?.ok
          ? `QUESTXPLOIT v${r.version ?? VERSION} // RUST-WASM`
          : `QUESTXPLOIT v${VERSION}`;
      }
    });

    drawer.append(metrics, cmds, tabs, pane, foot);
    root.append(bar, drawer);
    document.body.append(root);

    this.unsub = this.engine.onChange(() => this.render());
    this.render();
  }

  destroy(): void {
    this.unsub?.();
    this.root?.remove();
    this.root = null;
  }

  private toggleCollapse(): void {
    this.collapsed = !this.collapsed;
    this.root?.classList.toggle("is-collapsed", this.collapsed);
    if (this.chevronEl) this.chevronEl.textContent = this.collapsed ? "▲" : "▼";
  }

  render(): void {
    if (!this.root || !this.metricEls || !this.paneEl) return;

    const snap = this.engine.getSnapshot();
    this.metricEls.act.textContent = String(snap.counts.active);
    this.metricEls.que.textContent = String(snap.counts.queued);
    this.metricEls.don.textContent = String(snap.counts.completed);
    this.metricEls.err.textContent = String(snap.counts.failed);

    if (this.modeBtn) this.modeBtn.textContent = snap.sequentialMode ? "SEQ" : "PAR";
    if (this.muteBtn) this.muteBtn.textContent = snap.keepAliveMuted ? "AUD:MUTE" : "AUD:ON";
    if (this.enrollBtn) {
      this.enrollBtn.disabled = this.engine.enrollingAll;
      this.enrollBtn.textContent = this.engine.enrollingAll
        ? "ENROLLING"
        : snap.unenrolledCount > 0
          ? `ENROLL(${snap.unenrolledCount})`
          : "ENROLL";
    }

    // Ticker readout
    const active = this.engine.entries.find((e) => e.status === "active");
    if (this.tickerEl && this.livePill) {
      if (active) {
        const pct =
          active.secondsNeeded > 0
            ? Math.min(100, Math.round((active.secondsDone / active.secondsNeeded) * 100))
            : 0;
        this.tickerEl.textContent = `[${active.taskCode}] ${pct}% ${active.title}`;
        this.livePill.textContent = "LIVE";
        this.livePill.classList.add("is-live");
      } else if (snap.counts.queued > 0) {
        this.tickerEl.textContent = `${snap.counts.queued} queued :: waiting`;
        this.livePill.textContent = "QUEUE";
        this.livePill.classList.remove("is-live");
      } else {
        this.tickerEl.textContent = `ONLINE :: ${this.engine.quests.size} indexed`;
        this.livePill.textContent = "IDLE";
        this.livePill.classList.remove("is-live");
      }
    }

    // Tabs active class
    for (const [id, btn] of this.tabButtons) {
      btn.classList.toggle("is-active", id === this.activeTab);
    }

    // Render active pane
    if (!this.collapsed) {
      if (this.activeTab === "queue") this.renderQueue(this.paneEl);
      else if (this.activeTab === "log") this.renderLog(this.paneEl);
      else this.renderRegions(this.paneEl);
    }

    this.markDiscordCards();
  }

  private renderQueue(container: HTMLDivElement): void {
    const entries = this.engine.entries;
    if (entries.length === 0) {
      container.replaceChildren(
        el("div", "qx-empty", "No active quests in queue. Accept a quest or hit ENROLL / SCAN.")
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const entry of entries) {
      frag.append(this.buildQuestRow(entry));
    }
    container.replaceChildren(frag);
  }

  private buildQuestRow(entry: QuestEntry): HTMLDivElement {
    const row = el("div", `qx-row is-${entry.status}`);

    const top = el("div", "qx-row-top");
    top.append(
      el("span", "qx-tag", entry.taskCode),
      el("span", "qx-row-title", entry.title),
      el("span", `qx-row-state is-${entry.status}`, entry.status.toUpperCase())
    );
    row.title = entry.title;

    const mid = el("div", "qx-row-mid");
    const pct =
      entry.secondsNeeded > 0
        ? Math.min(100, Math.round((entry.secondsDone / entry.secondsNeeded) * 100))
        : entry.status === "completed"
          ? 100
          : 0;
    mid.append(
      el("span", "qx-ascii-bar", `${asciiBar(entry.secondsDone, entry.secondsNeeded)} ${String(pct).padStart(3, " ")}%`),
      el("span", "qx-row-detail", entry.error || entry.detail || entry.progressText)
    );

    if (entry.status === "active" || entry.status === "queued") {
      const pause = el("button", "qx-row-btn", "PAUSE");
      pause.type = "button";
      pause.addEventListener("click", () => this.engine.pauseEntry(entry.id));
      mid.append(pause);
    } else if (entry.status === "paused") {
      const resume = el("button", "qx-row-btn", "RUN");
      resume.type = "button";
      resume.addEventListener("click", () => this.engine.resumeEntry(entry.id));
      mid.append(resume);
    } else if (entry.status === "failed") {
      const retry = el("button", "qx-row-btn", "RETRY");
      retry.type = "button";
      retry.addEventListener("click", () => this.engine.retryEntry(entry.id));
      mid.append(retry);
    }

    row.append(top, mid);
    return row;
  }

  private renderLog(container: HTMLDivElement): void {
    const logs = this.engine.logs;
    if (logs.length === 0) {
      container.replaceChildren(el("div", "qx-empty", "Log buffer empty."));
      return;
    }
    const frag = document.createDocumentFragment();
    for (let i = logs.length - 1; i >= 0; i--) {
      const line = logs[i];
      const row = el("div", "qx-log-line");
      row.append(el("span", "qx-log-ts", line.ts), el("span", `qx-log-msg is-${line.level}`, line.msg));
      frag.append(row);
    }
    container.replaceChildren(frag);
  }

  private renderRegions(container: HTMLDivElement): void {
    const existingInput = container.querySelector(".qx-search") as HTMLInputElement | null;
    const preserveFocus = document.activeElement === existingInput;

    const search = el("input", "qx-search");
    search.type = "search";
    search.placeholder = "Filter region or US state (Rust/WASM)...";
    search.value = this.regionQuery;
    search.addEventListener("input", () => {
      this.regionQuery = search.value;
      this.regionCache = null;
      const seq = ++this.regionReqSeq;
      const qVal = this.regionQuery;
      void sendRuntime({ action: ACTIONS.WASM_FILTER_REGIONS, query: qVal }).then((res) => {
        if (seq !== this.regionReqSeq) return;
        const r = res as { ok?: boolean; regions?: Array<{ code: string; name: string; kind: "country" | "state" }> };
        if (r?.ok && Array.isArray(r.regions)) {
          this.regionCache = r.regions;
          if (this.activeTab === "regions") this.renderRegions(container);
        }
      });
      this.renderRegions(container);
    });

    const frag = document.createDocumentFragment();
    frag.append(search);
    const q = this.regionQuery.trim().toLowerCase();

    if (this.regionCache) {
      for (const r of this.regionCache) {
        const row = el("div", "qx-reg-row");
        if (r.kind === "country") {
          const flagUrl = flagAssetUrl(r.code);
          if (flagUrl) {
            const img = el("img", "qx-reg-flag");
            img.src = flagUrl;
            img.alt = r.code.toUpperCase();
            img.loading = "lazy";
            row.append(img);
          }
        }
        row.append(el("span", "", r.name), el("span", "qx-reg-code", r.code.toUpperCase()));
        frag.append(row);
      }
    } else {
      const matchingRegions = REGIONS.filter(
        (r) => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)
      );
      for (const r of matchingRegions) {
        const row = el("div", "qx-reg-row");
        const flagUrl = flagAssetUrl(r.code);
        if (flagUrl) {
          const img = el("img", "qx-reg-flag");
          img.src = flagUrl;
          img.alt = r.code.toUpperCase();
          img.loading = "lazy";
          row.append(img);
        }
        row.append(el("span", "", r.name), el("span", "qx-reg-code", r.code.toUpperCase()));
        frag.append(row);
      }

      if (q) {
        for (const st of US_STATES.filter(
          (s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
        )) {
          const row = el("div", "qx-reg-row");
          row.append(el("span", "", `${st.name}, US`), el("span", "qx-reg-code", `US-${st.code}`));
          frag.append(row);
        }
      }
    }

    container.replaceChildren(frag);
    if (preserveFocus) {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    }
  }

  private markDiscordCards(): void {
    try {
      for (const entry of this.engine.entries) {
        const card = document.querySelector(`[data-quest-id="${CSS.escape(entry.id)}"], [id$="-${CSS.escape(entry.id)}"]`);
        if (card instanceof HTMLElement) {
          card.dataset.qxCardStatus = entry.status;
        }
      }
    } catch {
      /* ignore */
    }
  }
}
