/*
 * QuestXploit v1.0 — Shared constants & protocol definitions
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */

export const BRAND = "QuestXploit";
export const VERSION = "1.0";
export const REPO_URL = "https://github.com/ChroloxPC";

export const DISCORD_HOSTS = ["discord.com", "canary.discord.com", "ptb.discord.com"] as const;
export const QUEST_HOME_URLS = [
  "https://discord.com/quest-home*",
  "https://canary.discord.com/quest-home*",
  "https://ptb.discord.com/quest-home*"
];

export const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Discord/1.0.0 Chrome/120.0.0.0 Electron/28.0.0 Safari/537.36";

export const DESKTOP_PROPS = Object.freeze({
  os: "Windows",
  browser: "Chrome",
  device: "",
  browser_version: "120.0.0.0",
  os_version: "10"
});

export const TASK_PRIORITY = [
  "ACHIEVEMENT_IN_ACTIVITY",
  "WATCH_VIDEO",
  "PLAY_ON_DESKTOP",
  "STREAM_ON_DESKTOP",
  "PLAY_ACTIVITY",
  "WATCH_VIDEO_ON_MOBILE"
] as const;

export const TASK_SHORT_CODE: Record<string, string> = {
  WATCH_VIDEO: "VID",
  WATCH_VIDEO_ON_MOBILE: "MOB",
  PLAY_ON_DESKTOP: "DSK",
  STREAM_ON_DESKTOP: "STR",
  PLAY_ACTIVITY: "ACT",
  ACHIEVEMENT_IN_ACTIVITY: "ACH"
};

export const MSG_SOURCE = {
  MAIN: "QuestXploit-main",
  EXT: "QuestXploit-extension",
  OFFSCREEN: "QuestXploit-offscreen",
  POPUP: "QuestXploit-popup"
} as const;

export const ACTIONS = {
  OPEN_QUEST_HOME: "__qx_open_quest_home",
  RESET_STATE: "__qx_reset_state",
  GET_MODE: "__qx_gm",
  SET_MODE: "__qx_sm",
  AUDIO_START: "__qx_audio_start",
  AUDIO_METADATA: "__qx_audio_metadata",
  AUDIO_VOLUME: "__qx_audio_volume",
  AUDIO_STOP: "__qx_audio_stop",
  KEEPALIVE_MUTE_GET: "__qx_keepalive_mute_get",
  KEEPALIVE_MUTE_SET: "__qx_keepalive_mute_set",
  EXCHANGE_ACF: "__qx_xa",
  HB_START: "__qx_hb_start",
  HB_STOP: "__qx_hb_stop",
  HB_TICK: "__qx_hb_tick",
  CLICK_QUESTS_NAV: "__qx_click_quests_nav",
  REGIONAL_CONSENT_GET: "__qx_regional_consent_get",
  REGIONAL_CONSENT_SET: "__qx_regional_consent_set",
  DATA_CONSENT_STATUS: "__qx_data_consent_status",
  WASM_STATUS: "__qx_wasm_status",
  WASM_FILTER_REGIONS: "__qx_wasm_filter_regions",
  WASM_LOG_PUSH: "__qx_wasm_log_push",
  WASM_LOG_DUMP: "__qx_wasm_log_dump",
  POPUP_FETCH: "__qx_popup_fetch",
  POPUP_SCAN: "__qx_popup_scan",
  POPUP_ENROLL_ALL: "__qx_popup_enroll_all",
  POPUP_SET_MODE: "__qx_popup_set_mode"
} as const;

export const ALLOWED_PAGE_ACTIONS = new Set<string>([
  ACTIONS.RESET_STATE,
  ACTIONS.GET_MODE,
  ACTIONS.SET_MODE,
  ACTIONS.AUDIO_START,
  ACTIONS.AUDIO_METADATA,
  ACTIONS.AUDIO_VOLUME,
  ACTIONS.AUDIO_STOP,
  ACTIONS.KEEPALIVE_MUTE_GET,
  ACTIONS.KEEPALIVE_MUTE_SET,
  ACTIONS.EXCHANGE_ACF,
  ACTIONS.HB_START,
  ACTIONS.HB_STOP,
  ACTIONS.REGIONAL_CONSENT_GET,
  ACTIONS.REGIONAL_CONSENT_SET,
  ACTIONS.DATA_CONSENT_STATUS,
  ACTIONS.WASM_STATUS,
  ACTIONS.WASM_FILTER_REGIONS,
  ACTIONS.WASM_LOG_PUSH,
  ACTIONS.WASM_LOG_DUMP
]);

export const STORAGE_KEYS = {
  SEQUENTIAL_MODE: "sequentialMode",
  KEEPALIVE_MUTE: "keepAliveMuted",
  REGIONAL_CONSENT: "qxRegionalTokenConsentV1",
  PENDING_TABS: "qxPendingQuestHomeTabs",
  USER_ID_CACHE: "qx_user_id_cache"
} as const;

/** Silent looping WAV used for background keep-alive audio (Chrome offscreen / Firefox page audio). */
export const SILENT_WAV_DATA_URL =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
