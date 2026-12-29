/*
 * QuestXploit v1.0 — Rust/WASM Core Loader & Typed Wrapper
 * Zero-dependency linear-memory UTF-8 ABI compiled from crates/questxploit-core.
 * Runs in Chrome MV3 (service worker / popup / offscreen) and Firefox MV3.
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */

interface QxWasmExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  qx_alloc(len: number): number;
  qx_free(ptr: number, len: number): void;
  qx_last_len(): number;
  qx_version(): number;
  qx_is_snowflake(ptr: number, len: number): number;
  qx_clamp_volume(v: number): number;
  qx_validate_discordsays_url(ptr: number, len: number): number;
  qx_validate_referer(refPtr: number, refLen: number, hostPtr: number, hostLen: number): number;
  qx_validate_contract(ptr: number, len: number): number;
  qx_patch_super_props(ptr: number, len: number): number;
  qx_pick_task(ptr: number, len: number): number;
  qx_next_video_ts(enrolledMs: number, nowMs: number, doneSec: number, targetSec: number): number;
  qx_progress_bar(done: number, target: number, width: number): number;
  qx_filter_regions(ptr: number, len: number): number;
  qx_alloc_rule_id(): number;
  qx_release_rule_id(id: number): void;
  qx_log_push(tsPtr: number, tsLen: number, lvlPtr: number, lvlLen: number, msgPtr: number, msgLen: number): void;
  qx_log_dump(): number;
  qx_log_clear(): void;
}

export interface NormalizedWasmContract {
  endpoint: string;
  host: string;
  refererUrlFilter: string;
  activityReferrer: string;
  intervalMs: number;
  maxTicks: number;
}

export interface WasmRegionEntry {
  code: string;
  name: string;
  kind: "country" | "state";
}

export interface WasmLogEntry {
  ts: string;
  level: "info" | "ok" | "warn" | "err";
  msg: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class QuestXploitWasm {
  private readonly ex: QxWasmExports;

  private constructor(exports: QxWasmExports) {
    this.ex = exports;
  }

  static async load(wasmUrl: string): Promise<QuestXploitWasm> {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`Failed to fetch WASM core: HTTP ${res.status}`);
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new QuestXploitWasm(instance.exports as QxWasmExports);
  }

  static async fromBytes(bytes: BufferSource): Promise<QuestXploitWasm> {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new QuestXploitWasm(instance.exports as QxWasmExports);
  }

  private writeStr(s: string): [number, number] {
    const bytes = encoder.encode(s);
    if (bytes.length === 0) return [0, 0];
    const ptr = this.ex.qx_alloc(bytes.length);
    new Uint8Array(this.ex.memory.buffer, ptr, bytes.length).set(bytes);
    return [ptr, bytes.length];
  }

  private readAndFreeStr(ptr: number): string {
    const len = this.ex.qx_last_len();
    if (!ptr || len === 0) return "";
    const out = decoder.decode(new Uint8Array(this.ex.memory.buffer, ptr, len));
    this.ex.qx_free(ptr, len);
    return out;
  }

  version(): string {
    return this.readAndFreeStr(this.ex.qx_version());
  }

  isSnowflake(id: string): boolean {
    const [p, l] = this.writeStr(id);
    try {
      return this.ex.qx_is_snowflake(p, l) === 1;
    } finally {
      this.ex.qx_free(p, l);
    }
  }

  clampVolume(vol: number): number {
    return this.ex.qx_clamp_volume(vol);
  }

  validateDiscordSaysUrl(url: string): boolean {
    const [p, l] = this.writeStr(url);
    try {
      return this.ex.qx_validate_discordsays_url(p, l) === 1;
    } finally {
      this.ex.qx_free(p, l);
    }
  }

  validateReferer(referer: string, allowedHost: string): boolean {
    const [rp, rl] = this.writeStr(referer);
    const [hp, hl] = this.writeStr(allowedHost);
    try {
      return this.ex.qx_validate_referer(rp, rl, hp, hl) === 1;
    } finally {
      this.ex.qx_free(rp, rl);
      this.ex.qx_free(hp, hl);
    }
  }

  validateContract(rawJson: string): NormalizedWasmContract | null {
    const [p, l] = this.writeStr(rawJson);
    try {
      const out = this.readAndFreeStr(this.ex.qx_validate_contract(p, l));
      return out ? (JSON.parse(out) as NormalizedWasmContract) : null;
    } finally {
      this.ex.qx_free(p, l);
    }
  }

  patchSuperProps(b64: string): string {
    const [p, l] = this.writeStr(b64);
    try {
      return this.readAndFreeStr(this.ex.qx_patch_super_props(p, l));
    } finally {
      this.ex.qx_free(p, l);
    }
  }

  pickTask(taskNamesCsv: string): { taskType: string; code: string } | null {
    const [p, l] = this.writeStr(taskNamesCsv);
    try {
      const out = this.readAndFreeStr(this.ex.qx_pick_task(p, l));
      if (!out) return null;
      const idx = out.indexOf(":");
      return idx === -1 ? null : { taskType: out.slice(0, idx), code: out.slice(idx + 1) };
    } finally {
      this.ex.qx_free(p, l);
    }
  }

  nextVideoTimestamp(enrolledMs: number, nowMs: number, doneSec: number, targetSec: number): number {
    return this.ex.qx_next_video_ts(enrolledMs, nowMs, doneSec, targetSec);
  }

  progressBar(done: number, target: number, width = 10): string {
    return this.readAndFreeStr(this.ex.qx_progress_bar(done, target, width));
  }

  filterRegions(query: string): WasmRegionEntry[] {
    const [p, l] = this.writeStr(query);
    try {
      const json = this.readAndFreeStr(this.ex.qx_filter_regions(p, l));
      return json ? (JSON.parse(json) as WasmRegionEntry[]) : [];
    } finally {
      this.ex.qx_free(p, l);
    }
  }

  allocRuleId(): number {
    return this.ex.qx_alloc_rule_id();
  }

  releaseRuleId(id: number): void {
    this.ex.qx_release_rule_id(id);
  }

  pushLog(ts: string, level: string, msg: string): void {
    const [tp, tl] = this.writeStr(ts);
    const [lp, ll] = this.writeStr(level);
    const [mp, ml] = this.writeStr(msg);
    try {
      this.ex.qx_log_push(tp, tl, lp, ll, mp, ml);
    } finally {
      this.ex.qx_free(tp, tl);
      this.ex.qx_free(lp, ll);
      this.ex.qx_free(mp, ml);
    }
  }

  dumpLogs(): WasmLogEntry[] {
    const json = this.readAndFreeStr(this.ex.qx_log_dump());
    return json ? (JSON.parse(json) as WasmLogEntry[]) : [];
  }

  clearLogs(): void {
    this.ex.qx_log_clear();
  }
}

let cachedPromise: Promise<QuestXploitWasm | null> | null = null;

/** Load core.wasm from extension root (Chrome/Firefox MV3 extension page or service worker). */
export function getWasmCore(): Promise<QuestXploitWasm | null> {
  if (!cachedPromise) {
    cachedPromise = (async () => {
      try {
        const ext = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome;
        const url = ext.runtime.getURL("core.wasm");
        return await QuestXploitWasm.load(url);
      } catch (err) {
        console.warn("[QuestXploit] WASM core load failed:", err);
        return null;
      }
    })();
  }
  return cachedPromise;
}
