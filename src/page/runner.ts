/*
 * QuestXploit v1.0 — Quest Automation Engine
 * Supports: WATCH_VIDEO, WATCH_VIDEO_ON_MOBILE, PLAY_ON_DESKTOP,
 *           STREAM_ON_DESKTOP, PLAY_ACTIVITY, ACHIEVEMENT_IN_ACTIVITY
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import {
  ACTIONS,
  MSG_SOURCE,
  STORAGE_KEYS,
  TASK_SHORT_CODE,
  VERSION
} from "../shared/constants";
import type { DiscordQuest, LogLine, PopupSnapshot, QuestEntry } from "../shared/types";
import { KeepAliveAudio, sendRuntime } from "./audio";
import {
  buildEnrollPayload,
  type DiscordStores,
  getTaskConfig,
  isCompleted,
  isEnrolled,
  isExpired,
  normalizeQuest,
  pickTaskType,
  resolveActivityReferrer,
  resolveCurrentUserId
} from "./webpack";

export type EngineListener = () => void;

const MAX_LOGS = 120;

export class QuestEngine {
  readonly stores: DiscordStores;
  readonly audio = new KeepAliveAudio();
  readonly quests = new Map<string, DiscordQuest>();
  readonly entries: QuestEntry[] = [];
  readonly entryMap = new Map<string, QuestEntry>();
  readonly logs: LogLine[] = [];

  sequentialMode = true;
  cooldownUntil = 0;
  lastRefreshAt = 0;
  userId: string | null = null;
  enrollingAll = false;

  private listeners = new Set<EngineListener>();
  private pumping = false;
  private channel: BroadcastChannel | null = null;
  private isLeader = true;
  private tabId = Math.random().toString(36).slice(2);
  private startedAt = Date.now();
  private peers = new Map<string, { startedAt: number; lastSeen: number }>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private hbTimer: ReturnType<typeof setInterval> | null = null;

  constructor(stores: DiscordStores) {
    this.stores = stores;
    this.userId = resolveCurrentUserId(stores);
  }

  onChange(fn: EngineListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
    void this.syncAudioMeta();
  }

  log(level: LogLine["level"], msg: string): void {
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
    this.logs.push({ ts, level, msg });
    if (this.logs.length > MAX_LOGS) this.logs.shift();
    void sendRuntime({ action: ACTIONS.WASM_LOG_PUSH, ts, level, text: msg }).catch(() => {});
    if (level === "err") console.error(`[QuestXploit] ${msg}`);
    else if (level === "warn") console.warn(`[QuestXploit] ${msg}`);
    else console.debug(`[QuestXploit] ${msg}`);
    this.emit();
  }

  async init(): Promise<void> {
    await this.audio.init();
    try {
      const modeRes = (await sendRuntime({ action: ACTIONS.GET_MODE })) as {
        sequentialMode?: boolean;
      };
      if (typeof modeRes?.sequentialMode === "boolean") {
        this.sequentialMode = modeRes.sequentialMode;
      }
    } catch {
      /* default sequential */
    }

    this.setupTabSync();
    this.log("ok", `ENGINE ONLINE v${VERSION} (${this.sequentialMode ? "SEQ" : "PAR"})`);
    await this.scan(true);

    // Periodic store + account switch watch
    this.pollTimer = setInterval(() => {
      if (document.hidden) return;
      this.checkAccountSwitch();
      void this.scan(false);
    }, 15_000);
  }

  destroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.hbTimer) clearInterval(this.hbTimer);
    this.channel?.close();
    void this.audio.stop();
  }

  private setupTabSync(): void {
    try {
      this.channel = new BroadcastChannel("QuestXploit_tab_sync");
      const post = (type: string, extra?: Record<string, unknown>) =>
        this.channel?.postMessage({ type, tabId: this.tabId, startedAt: this.startedAt, ...extra });

      const electLeader = () => {
        const now = Date.now();
        for (const [id, p] of this.peers) {
          if (now - p.lastSeen > 15_000) this.peers.delete(id);
        }
        const candidates = [
          { id: this.tabId, startedAt: this.startedAt },
          ...Array.from(this.peers, ([id, p]) => ({ id, startedAt: p.startedAt }))
        ].sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));
        this.isLeader = candidates[0]?.id === this.tabId;
      };

      this.channel.onmessage = (ev) => {
        const d = ev.data as {
          type?: string;
          tabId?: string;
          startedAt?: number;
          sequentialMode?: boolean;
        };
        if (!d || d.tabId === this.tabId) return;
        if ((d.type === "claim" || d.type === "heartbeat") && Number.isFinite(d.startedAt)) {
          this.peers.set(d.tabId!, { startedAt: d.startedAt!, lastSeen: Date.now() });
          electLeader();
          if (d.type === "claim") post("heartbeat");
        } else if (d.type === "quest-mode" && typeof d.sequentialMode === "boolean") {
          this.sequentialMode = d.sequentialMode;
          this.emit();
          this.pump();
        }
      };

      post("claim");
      this.hbTimer = setInterval(() => {
        post("heartbeat");
        electLeader();
      }, 5_000);
    } catch {
      this.isLeader = true;
    }
  }

  private checkAccountSwitch(): void {
    const nextId = resolveCurrentUserId(this.stores);
    if (this.userId && nextId && nextId !== this.userId) {
      this.log("warn", "ACCOUNT SWITCH DETECTED — resetting queue");
      this.userId = nextId;
      for (const e of this.entries) e.runToken = 0;
      this.entries.length = 0;
      this.entryMap.clear();
      this.quests.clear();
      this.cooldownUntil = 0;
      void this.audio.stop();
      this.emit();
    } else if (!this.userId && nextId) {
      this.userId = nextId;
    }
  }

  async setSequentialMode(val: boolean): Promise<void> {
    this.sequentialMode = val;
    await sendRuntime({ action: ACTIONS.SET_MODE, sequentialMode: val });
    this.channel?.postMessage({ type: "quest-mode", tabId: this.tabId, sequentialMode: val });
    this.log("info", `MODE -> ${val ? "SEQUENTIAL" : "PARALLEL"}`);
    this.emit();
    this.pump();
  }

  async resetAll(): Promise<void> {
    this.log("warn", "RESETTING ENGINE STATE...");
    for (const e of this.entries) {
      e.runToken = 0;
      if (e.status === "active") {
        void sendRuntime({ action: ACTIONS.HB_STOP, questId: e.id });
      }
    }
    this.entries.length = 0;
    this.entryMap.clear();
    this.quests.clear();
    this.cooldownUntil = 0;
    await this.audio.stop();
    await sendRuntime({ action: ACTIONS.RESET_STATE });
    try {
      localStorage.removeItem(STORAGE_KEYS.USER_ID_CACHE);
    } catch {
      /* ignore */
    }
    this.sequentialMode = true;
    this.log("ok", "STATE CLEARED");
    this.emit();
    await this.scan(true);
  }

  private async syncAudioMeta(): Promise<void> {
    const active = this.entries.filter((e) => e.status === "active");
    if (active.length > 0) {
      const lead = active[0];
      const pct = lead.secondsNeeded > 0 ? Math.min(100, Math.round((lead.secondsDone / lead.secondsNeeded) * 100)) : 0;
      await this.audio.start();
      await this.audio.updateMetadata({
        title: `[${lead.taskCode}] ${pct}% ${lead.title}`,
        artist: `QuestXploit v${VERSION}`,
        album: "Discord"
      });
    } else if (this.entries.every((e) => e.status !== "queued")) {
      await this.audio.stop();
    }
  }

  private loadFromStore(): void {
    const rawMap = this.stores.questsStore?.quests;
    if (!rawMap) return;
    const iter =
      typeof rawMap.values === "function" ? rawMap.values() : Object.values(rawMap);
    for (const raw of iter as Iterable<DiscordQuest>) {
      if (!raw?.id) continue;
      const q = normalizeQuest(raw);
      this.quests.set(String(q.id), q);
    }
  }

  async scan(force = false): Promise<number> {
    this.loadFromStore();
    const now = Date.now();
    if (force || now - this.lastRefreshAt > 25_000) {
      this.lastRefreshAt = now;
      try {
        const res = await this.stores.api?.get?.({ url: "/quests/@me" });
        const list = (res?.body?.quests ?? (Array.isArray(res?.body) ? res.body : [])) as DiscordQuest[];
        for (const raw of list) {
          if (!raw?.id) continue;
          const q = normalizeQuest(raw);
          this.quests.set(String(q.id), q);
        }
        if (force) this.log("info", `SCAN COMPLETE: ${this.quests.size} quests indexed`);
      } catch (err) {
        if (force) this.log("warn", `SCAN /quests/@me FAILED: ${this.errMsg(err)}`);
      }
    }

    let added = 0;
    for (const q of this.quests.values()) {
      if (isExpired(q)) continue;
      const taskType = pickTaskType(q);
      if (!taskType) continue;

      const existing = this.entryMap.get(q.id);
      if (isCompleted(q)) {
        if (existing && existing.status !== "completed") {
          this.updateEntry(existing, {
            status: "completed",
            secondsDone: existing.secondsNeeded,
            progressText: `${existing.secondsNeeded}/${existing.secondsNeeded}`,
            detail: "Completed",
            completedAt: Date.now()
          });
        }
        continue;
      }

      if (!isEnrolled(q)) continue;

      const tasks = getTaskConfig(q)?.tasks;
      const target = tasks?.[taskType]?.target ?? 0;
      const done =
        q.userStatus?.progress?.[taskType]?.value ??
        q.user_status?.progress?.[taskType]?.value ??
        0;
      const title = q.config?.messages?.questName ?? q.config?.messages?.quest_name ?? q.id;
      const gameTitle = q.config?.messages?.gameTitle ?? q.config?.messages?.game_title ?? title;

      if (!existing) {
        const entry: QuestEntry = {
          id: q.id,
          title,
          gameTitle,
          taskType,
          taskCode: TASK_SHORT_CODE[taskType] ?? "QST",
          status: "queued",
          secondsDone: Math.floor(done),
          secondsNeeded: target,
          progressText: `${Math.floor(done)}/${target}`,
          detail: "Queued"
        };
        this.entries.push(entry);
        this.entryMap.set(q.id, entry);
        added++;
        this.log("info", `QUEUED [${entry.taskCode}] ${title}`);
      }
    }

    this.emit();
    this.pump();
    return added;
  }

  getUnenrolledCount(): number {
    let count = 0;
    for (const q of this.quests.values()) {
      if (!isExpired(q) && !isCompleted(q) && !isEnrolled(q) && pickTaskType(q)) count++;
    }
    return count;
  }

  async enrollAll(): Promise<{ ok: boolean; enrolled: number; rateLimited: boolean }> {
    if (this.enrollingAll) return { ok: false, enrolled: 0, rateLimited: false };
    this.enrollingAll = true;
    this.emit();
    let enrolled = 0;
    let rateLimited = false;

    try {
      const targets = Array.from(this.quests.values()).filter(
        (q) => !isExpired(q) && !isCompleted(q) && !isEnrolled(q) && pickTaskType(q)
      );
      this.log("info", `ENROLL ALL: ${targets.length} available`);

      for (const q of targets) {
        if (this.cooldownUntil > Date.now()) {
          rateLimited = true;
          this.log("warn", `COOLDOWN ACTIVE (${Math.ceil((this.cooldownUntil - Date.now()) / 60_000)}m)`);
          break;
        }
        const ok = await this.enrollQuest(q);
        if (ok.ok) enrolled++;
        else if (ok.rateLimited) {
          rateLimited = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 900));
      }
      await this.scan(true);
      this.log("ok", `ENROLL ALL DONE: +${enrolled} accepted`);
      return { ok: true, enrolled, rateLimited };
    } finally {
      this.enrollingAll = false;
      this.emit();
    }
  }

  async enrollQuest(q: DiscordQuest): Promise<{ ok: boolean; rateLimited?: boolean }> {
    if (isEnrolled(q)) return { ok: true };
    const title = q.config?.messages?.questName ?? q.id;
    try {
      const res = await this.stores.api.post({
        url: `/quests/${q.id}/enroll`,
        body: buildEnrollPayload(q)
      });
      if (res && (res.ok || res.status === 200 || res.status === 204)) {
        this.cooldownUntil = 0;
        const us = res.body?.user_status ?? (res.body?.enrolled_at ? res.body : { enrolled_at: new Date().toISOString() });
        q.userStatus = {
          enrolledAt: us.enrolled_at ?? us.enrolledAt ?? new Date().toISOString(),
          completedAt: us.completed_at ?? us.completedAt ?? null,
          claimedAt: us.claimed_at ?? us.claimedAt ?? null,
          progress: us.progress ?? {}
        };
        q.user_status = {
          enrolled_at: q.userStatus.enrolledAt,
          completed_at: q.userStatus.completedAt,
          claimed_at: q.userStatus.claimedAt,
          progress: q.userStatus.progress
        };
        this.quests.set(q.id, q);
        this.log("ok", `ENROLLED ${title}`);
        return { ok: true };
      }
      return { ok: false };
    } catch (err) {
      const e = err as { status?: number; body?: { retry_after?: number } };
      if (e?.status === 429 || e?.body?.retry_after) {
        const sec = Number(e?.body?.retry_after ?? 60);
        this.cooldownUntil = Date.now() + sec * 1000;
        this.log("warn", `RATE LIMITED on ${title} (${Math.ceil(sec / 60)}m)`);
        return { ok: false, rateLimited: true };
      }
      this.log("err", `ENROLL FAILED ${title}: ${this.errMsg(err)}`);
      return { ok: false };
    }
  }

  pauseEntry(id: string): void {
    const entry = this.entryMap.get(id);
    if (!entry || (entry.status !== "active" && entry.status !== "queued")) return;
    entry.runToken = 0;
    entry.pausedByUser = true;
    void sendRuntime({ action: ACTIONS.HB_STOP, questId: id });
    this.updateEntry(entry, { status: "paused", detail: "Paused by operator" });
    this.log("info", `PAUSED [${entry.taskCode}] ${entry.title}`);
    this.pump();
  }

  resumeEntry(id: string): void {
    const entry = this.entryMap.get(id);
    if (!entry || entry.status !== "paused") return;
    entry.pausedByUser = false;
    this.updateEntry(entry, { status: "queued", detail: "Re-queued", error: undefined });
    this.log("info", `RESUMED [${entry.taskCode}] ${entry.title}`);
    this.pump();
  }

  retryEntry(id: string): void {
    const entry = this.entryMap.get(id);
    if (!entry) return;
    entry.pausedByUser = false;
    entry.runToken = 0;
    this.updateEntry(entry, { status: "queued", detail: "Retrying...", error: undefined });
    this.log("info", `RETRY [${entry.taskCode}] ${entry.title}`);
    this.pump();
  }

  getSnapshot(): PopupSnapshot {
    const counts = { active: 0, queued: 0, completed: 0, failed: 0, paused: 0 };
    let activeEntry: QuestEntry | null = null;
    for (const e of this.entries) {
      counts[e.status]++;
      if (e.status === "active" && !activeEntry) activeEntry = e;
    }
    return {
      ok: true,
      version: VERSION,
      online: true,
      sequentialMode: this.sequentialMode,
      keepAliveMuted: this.audio.isMuted(),
      counts,
      activeTitle: activeEntry?.title ?? null,
      activeProgress: activeEntry ? activeEntry.progressText : null,
      unenrolledCount: this.getUnenrolledCount()
    };
  }

  private updateEntry(entry: QuestEntry, patch: Partial<QuestEntry>): void {
    Object.assign(entry, patch);
    this.emit();
  }

  private errMsg(err: unknown): string {
    if (!err) return "Unknown error";
    const e = err as { body?: { message?: string; code?: number }; message?: string; status?: number };
    const code = e.body?.code;
    const bodyMsg = e.body?.message;
    if (bodyMsg) return code ? `${code}: ${bodyMsg}` : bodyMsg;
    if (e.message) return e.message;
    return String(err);
  }

  private getDiscordErrorCode(err: unknown): number | undefined {
    const e = err as { body?: { code?: number }; discordCode?: number };
    return e?.discordCode ?? e?.body?.code;
  }

  private pump(): void {
    if (this.pumping || !this.isLeader) return;
    this.pumping = true;
    try {
      const hasActive = this.entries.some((e) => e.status === "active");
      for (const entry of this.entries) {
        if (entry.status !== "queued") continue;
        if (this.sequentialMode && hasActive) break;
        void this.runEntry(entry);
        if (this.sequentialMode) break;
      }
    } finally {
      this.pumping = false;
    }
  }

  private async sleepInterruptible(ms: number, entry: QuestEntry, token: number): Promise<void> {
    let elapsed = 0;
    while (elapsed < ms) {
      if (entry.status !== "active" || entry.runToken !== token) return;
      const step = Math.min(500, ms - elapsed);
      await new Promise((r) => setTimeout(r, step));
      elapsed += step;
    }
  }

  private async revokeOAuth(appId?: string): Promise<void> {
    if (!appId) return;
    try {
      const res = await this.stores.api.get({ url: "/oauth2/tokens" });
      const list = Array.isArray(res?.body)
        ? res.body
        : Array.isArray(res?.body?.tokens)
          ? res.body.tokens
          : [];
      const found = list.find((t: Record<string, unknown>) => {
        const app = (t.application ?? t.app ?? {}) as { id?: string };
        const id = app.id ?? t.application_id ?? t.client_id ?? t.applicationId;
        return id != null && String(id) === String(appId);
      }) as { id?: string } | undefined;
      if (!found?.id) return;
      const del = this.stores.api.delete ?? this.stores.api.del;
      if (typeof del === "function") {
        await del.call(this.stores.api, { url: `/oauth2/tokens/${encodeURIComponent(String(found.id))}` });
      }
    } catch {
      /* non-fatal */
    }
  }

  private async runEntry(entry: QuestEntry): Promise<void> {
    const token = Math.random();
    entry.runToken = token;
    const aborted = () => entry.status !== "active" || entry.runToken !== token;

    this.updateEntry(entry, { status: "active", startedAt: Date.now(), detail: `INIT ${entry.taskCode}` });
    this.log("info", `START [${entry.taskCode}] ${entry.title}`);

    const q = this.quests.get(entry.id) ?? this.stores.questsStore?.getQuest?.(entry.id);
    if (!q) {
      this.updateEntry(entry, { status: "failed", error: "Quest missing", detail: "Quest removed from store" });
      this.pump();
      return;
    }
    if (isCompleted(q)) {
      this.updateEntry(entry, {
        status: "completed",
        secondsDone: entry.secondsNeeded,
        progressText: `${entry.secondsNeeded}/${entry.secondsNeeded}`,
        detail: "Already completed",
        completedAt: Date.now()
      });
      this.pump();
      return;
    }

    const taskCfg = getTaskConfig(q);
    const taskDef = taskCfg?.tasks?.[entry.taskType];
    if (!taskDef) {
      this.updateEntry(entry, { status: "completed", detail: "Unsupported task type", progressText: "skip" });
      this.pump();
      return;
    }

    const target = taskDef.target ?? 0;
    const appId = taskDef.applications?.[0]?.id ?? q.config?.applicationId;
    const pid = Math.floor(Math.random() * 30_000) + 1_000;
    entry.secondsNeeded = target;

    let ticker: ReturnType<typeof setInterval> | null = null;
    const startTicker = (baseSec: number) => {
      if (ticker) clearInterval(ticker);
      let v = baseSec;
      entry.secondsDone = v;
      ticker = setInterval(() => {
        if (aborted() || v >= target) {
          if (ticker) clearInterval(ticker);
          return;
        }
        v++;
        entry.secondsDone = v;
        this.updateEntry(entry, { progressText: `${v}/${target}` });
      }, 1_000);
    };
    const stopTicker = () => {
      if (ticker) {
        clearInterval(ticker);
        ticker = null;
      }
    };

    try {
      const t = entry.taskType;

      /* ---- WATCH_VIDEO / WATCH_VIDEO_ON_MOBILE ---- */
      if (t === "WATCH_VIDEO" || t === "WATCH_VIDEO_ON_MOBILE") {
        const enrolledMs = new Date(q.userStatus?.enrolledAt ?? q.user_status?.enrolled_at ?? Date.now()).getTime();
        let doneSec = Math.floor(
          q.userStatus?.progress?.[t]?.value ?? q.user_status?.progress?.[t]?.value ?? 0
        );
        let serverDone = false;

        while (!aborted()) {
          const maxAllowed = Math.floor((Date.now() - enrolledMs) / 1000) + 10 - doneSec;
          const nextTs = doneSec + 7;
          if (maxAllowed >= 7) {
            try {
              const res = await this.stores.api.post({
                url: `/quests/${q.id}/video-progress`,
                body: { timestamp: Math.min(target, nextTs + Math.random()) }
              });
              serverDone = res?.body?.completed_at != null;
              doneSec = Math.max(doneSec, Math.min(target, nextTs));
              startTicker(doneSec);
              this.updateEntry(entry, {
                secondsDone: doneSec,
                progressText: `${doneSec}/${target}`,
                detail: `STREAMING ${doneSec}/${target}s`
              });
            } catch (err) {
              if (this.getDiscordErrorCode(err) === 260005) {
                this.log("ok", `DONE (260005) [${entry.taskCode}] ${entry.title}`);
                break;
              }
              throw err;
            }
          }
          if (nextTs >= target) break;
          await this.sleepInterruptible(1_000, entry, token);
        }

        stopTicker();
        if (aborted()) return;
        if (!serverDone) {
          try {
            await this.stores.api.post({
              url: `/quests/${q.id}/video-progress`,
              body: { timestamp: target }
            });
          } catch {
            /* non-fatal */
          }
        }
        this.markDone(entry, target, "Video complete");
      }

      /* ---- PLAY_ON_DESKTOP ---- */
      else if (t === "PLAY_ON_DESKTOP") {
        let doneSec = Math.max(
          entry.secondsDone,
          Math.floor(q.userStatus?.progress?.PLAY_ON_DESKTOP?.value ?? q.user_status?.progress?.PLAY_ON_DESKTOP?.value ?? 0)
        );
        startTicker(doneSec);

        while (!aborted()) {
          const res = await this.stores.api.post({
            url: `/quests/${q.id}/heartbeat`,
            body: { application_id: appId, terminal: false }
          });
          const status = res?.body?.user_status ?? res?.body;
          const val = status?.progress?.PLAY_ON_DESKTOP?.value;
          if (typeof val === "number") doneSec = Math.max(doneSec, Math.floor(val));
          startTicker(doneSec);
          this.updateEntry(entry, {
            secondsDone: doneSec,
            progressText: `${doneSec}/${target}`,
            detail: `DESKTOP HB ${doneSec}/${target}s`
          });

          if (status?.completed_at != null || status?.completedAt != null || doneSec >= target) {
            stopTicker();
            const fin = await this.stores.api.post({
              url: `/quests/${q.id}/heartbeat`,
              body: { application_id: appId, terminal: true }
            });
            const fs = fin?.body?.user_status ?? fin?.body;
            const fv = fs?.progress?.PLAY_ON_DESKTOP?.value;
            if (typeof fv === "number") doneSec = Math.max(doneSec, Math.floor(fv));
            if (fs?.completed_at != null || fs?.completedAt != null || doneSec >= target) break;
            startTicker(doneSec);
          }
          await this.sleepInterruptible(60_000, entry, token);
        }

        stopTicker();
        if (aborted()) return;
        this.markDone(entry, target, "Desktop play complete");
      }

      /* ---- STREAM_ON_DESKTOP ---- */
      else if (t === "STREAM_ON_DESKTOP") {
        if (!this.stores.streamingStore) {
          throw new Error("ApplicationStreamingStore unavailable");
        }
        const origFn = this.stores.streamingStore.getStreamerActiveStreamMetadata;
        this.stores.streamingStore.getStreamerActiveStreamMetadata = () => ({
          id: appId,
          pid,
          sourceName: null
        });

        await new Promise<void>((resolve, reject) => {
          let settled = false;
          let timeoutId: ReturnType<typeof setTimeout> | null = null;
          let abortPoll: ReturnType<typeof setInterval> | null = null;

          const cleanup = () => {
            if (settled) return;
            settled = true;
            if (timeoutId) clearTimeout(timeoutId);
            if (abortPoll) clearInterval(abortPoll);
            this.stores.streamingStore.getStreamerActiveStreamMetadata = origFn;
            this.stores.fluxDispatcher.unsubscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onBeat);
          };

          const armTimeout = () => {
            if (timeoutId) clearTimeout(timeoutId);
            timeoutId = setTimeout(() => {
              cleanup();
              reject(new Error("Stream not detected. Stream your screen in voice for 90s."));
            }, 90_000);
          };

          const onBeat = (payload: { userStatus?: { streamProgressSeconds?: number; progress?: { STREAM_ON_DESKTOP?: { value?: number } } } }) => {
            if (aborted()) {
              cleanup();
              resolve();
              return;
            }
            armTimeout();
            const sec =
              q.config?.configVersion === 1
                ? payload.userStatus?.streamProgressSeconds ?? 0
                : Math.floor(payload.userStatus?.progress?.STREAM_ON_DESKTOP?.value ?? 0);
            const cur = Math.max(entry.secondsDone, sec);
            startTicker(cur);
            this.updateEntry(entry, {
              secondsDone: cur,
              progressText: `${cur}/${target}`,
              detail: `STREAM HB ${cur}/${target}s`
            });
            if (cur >= target) {
              cleanup();
              resolve();
            }
          };

          this.stores.fluxDispatcher.subscribe("QUESTS_SEND_HEARTBEAT_SUCCESS", onBeat);
          abortPoll = setInterval(() => {
            if (aborted()) {
              cleanup();
              resolve();
            }
          }, 500);
          armTimeout();
          const initial = Math.floor(q.userStatus?.progress?.STREAM_ON_DESKTOP?.value ?? 0);
          startTicker(initial);
          this.updateEntry(entry, { detail: `Spoofing ${entry.gameTitle} (stream in VC required)` });
        });

        stopTicker();
        if (aborted()) return;
        this.markDone(entry, target, "Stream complete");
      }

      /* ---- PLAY_ACTIVITY ---- */
      else if (t === "PLAY_ACTIVITY") {
        const guilds = Object.values(
          (this.stores.guildChannelStore?.getAllGuilds?.() ?? {}) as Record<
            string,
            { VOCAL?: Array<{ channel?: { id?: string } }> }
          >
        );
        const channelId =
          this.stores.channelStore?.getSortedPrivateChannels?.()?.[0]?.id ??
          guilds.find((g) => g?.VOCAL?.length)?.VOCAL?.[0]?.channel?.id;
        if (!channelId) throw new Error("No voice channel available for activity quest");

        const streamKey = `call:${channelId}:1`;
        let doneSec = Math.max(
          entry.secondsDone,
          Math.floor(q.userStatus?.progress?.PLAY_ACTIVITY?.value ?? q.user_status?.progress?.PLAY_ACTIVITY?.value ?? 0)
        );
        startTicker(doneSec);

        while (!aborted()) {
          const res = await this.stores.api.post({
            url: `/quests/${q.id}/heartbeat`,
            body: { stream_key: streamKey, terminal: false }
          });
          const status = res?.body?.user_status ?? res?.body;
          const val = status?.progress?.PLAY_ACTIVITY?.value;
          if (typeof val === "number") doneSec = Math.max(doneSec, Math.floor(val));
          startTicker(doneSec);
          this.updateEntry(entry, {
            secondsDone: doneSec,
            progressText: `${doneSec}/${target}`,
            detail: `ACTIVITY HB ${doneSec}/${target}s`
          });

          if (status?.completed_at != null || status?.completedAt != null || doneSec >= target) {
            stopTicker();
            const fin = await this.stores.api.post({
              url: `/quests/${q.id}/heartbeat`,
              body: { stream_key: streamKey, terminal: true }
            });
            const fs = fin?.body?.user_status ?? fin?.body;
            const fv = fs?.progress?.PLAY_ACTIVITY?.value;
            if (typeof fv === "number") doneSec = Math.max(doneSec, Math.floor(fv));
            if (fs?.completed_at != null || fs?.completedAt != null || doneSec >= target) break;
            startTicker(doneSec);
          }
          await this.sleepInterruptible(20_000, entry, token);
        }

        stopTicker();
        if (aborted()) return;
        this.markDone(entry, target, "Activity complete");
      }

      /* ---- ACHIEVEMENT_IN_ACTIVITY ---- */
      else if (t === "ACHIEVEMENT_IN_ACTIVITY") {
        if (!appId) throw new Error("Missing application_id for achievement quest");
        this.updateEntry(entry, { detail: "OAUTH2 AUTHORIZING..." });

        let authCode: string | null = null;
        try {
          const authRes = await this.stores.api.post({
            url: `/oauth2/authorize?client_id=${appId}&response_type=code&scope=identify%20applications.entitlements&state=`,
            body: { authorize: true }
          });
          const loc = authRes?.body?.location as string | undefined;
          authCode = loc ? new URL(loc).searchParams.get("code") : null;
        } catch (err) {
          throw new Error(`OAuth authorize failed: ${this.errMsg(err)}`);
        }
        if (!authCode) throw new Error("No OAuth authorization code returned");

        try {
          const referrer = await resolveActivityReferrer(this.stores, appId);
          this.updateEntry(entry, { detail: "EXCHANGING ACF TOKEN..." });
          const exRes = (await sendRuntime(
            {
              action: ACTIONS.EXCHANGE_ACF,
              _au: `https://${appId}.discordsays.com/.proxy/acf/authorize`,
              _ac: authCode,
              _qi: q.id,
              _ar: referrer
            },
            30_000
          )) as { success?: boolean; acfToken?: string; error?: string };

          if (aborted()) return;
          if (!exRes?.success || !exRes.acfToken) {
            throw new Error(`ACF exchange failed: ${exRes?.error ?? "unknown"}`);
          }

          this.updateEntry(entry, { detail: "DISPATCHING ACF HEARTBEAT..." });
          await new Promise<void>((resolve, reject) => {
            let done = false;
            const cleanup = () => {
              if (done) return;
              done = true;
              clearInterval(abortPoll);
              clearTimeout(timer);
              window.removeEventListener("message", onTick);
              void sendRuntime({ action: ACTIONS.HB_STOP, questId: q.id });
            };

            const abortPoll = setInterval(() => {
              if (aborted()) {
                cleanup();
                resolve();
              }
            }, 500);

            const timer = setTimeout(() => {
              cleanup();
              reject(new Error("Achievement heartbeat timed out"));
            }, 45_000);

            const onTick = (ev: MessageEvent) => {
              if (ev.source !== window) return;
              const d = ev.data as {
                source?: string;
                type?: string;
                detail?: { questId?: string; done?: boolean; reason?: string; error?: string };
              };
              if (d?.source !== MSG_SOURCE.EXT || d.type !== ACTIONS.HB_TICK) return;
              const detail = d.detail;
              if (!detail || detail.questId !== q.id) return;
              if (detail.done) {
                cleanup();
                if (detail.reason === "server_error") {
                  reject(new Error(detail.error ?? "ACF server error"));
                } else {
                  resolve();
                }
              }
            };

            window.addEventListener("message", onTick);
            void sendRuntime({
              action: ACTIONS.HB_START,
              questId: q.id,
              contract: {
                endpoint: `https://${appId}.discordsays.com/.proxy/acf/quest/progress`,
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-Auth-Token": exRes.acfToken,
                  "X-Discord-Quest-ID": String(q.id)
                },
                body: JSON.stringify({ progress: target, quest_id: String(q.id) }),
                intervalMs: 5_000,
                maxTicks: 1,
                activityReferrer: referrer,
                stopConditions: {
                  completedField: "completed",
                  progressField: "progress",
                  questTarget: target
                }
              }
            });
          });

          if (aborted()) return;
          this.markDone(entry, target, "Achievement complete");
        } finally {
          void this.revokeOAuth(appId);
        }
      }
    } catch (err) {
      stopTicker();
      if (aborted()) return;
      const msg = this.errMsg(err);
      this.updateEntry(entry, {
        status: "failed",
        error: msg,
        detail: msg,
        completedAt: Date.now()
      });
      this.log("err", `FAIL [${entry.taskCode}] ${entry.title}: ${msg}`);
    } finally {
      this.pump();
    }
  }

  private markDone(entry: QuestEntry, target: number, detail: string): void {
    this.updateEntry(entry, {
      status: "completed",
      secondsDone: target,
      secondsNeeded: target,
      progressText: `${target}/${target}`,
      detail,
      completedAt: Date.now()
    });
    this.log("ok", `DONE [${entry.taskCode}] ${entry.title}`);
  }
}
