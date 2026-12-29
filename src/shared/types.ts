/*
 * QuestXploit v1.0 — Core TypeScript interfaces
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */

export type QuestTaskType =
  | "WATCH_VIDEO"
  | "WATCH_VIDEO_ON_MOBILE"
  | "PLAY_ON_DESKTOP"
  | "STREAM_ON_DESKTOP"
  | "PLAY_ACTIVITY"
  | "ACHIEVEMENT_IN_ACTIVITY";

export type QuestRunStatus = "queued" | "active" | "paused" | "completed" | "failed";

export interface DiscordTaskDef {
  target?: number;
  applications?: Array<{ id?: string; name?: string }>;
  type?: string;
}

export interface DiscordQuest {
  id: string;
  features?: number[];
  config?: {
    id?: string;
    configVersion?: number;
    expiresAt?: string;
    expires_at?: string;
    applicationId?: string;
    application?: { id?: string; name?: string };
    messages?: {
      questName?: string;
      quest_name?: string;
      gameTitle?: string;
      game_title?: string;
    };
    taskConfig?: { tasks?: Record<string, DiscordTaskDef> };
    taskConfigV2?: { tasks?: Record<string, DiscordTaskDef> };
    task_config?: { tasks?: Record<string, DiscordTaskDef> };
    task_config_v2?: { tasks?: Record<string, DiscordTaskDef> };
    rewardsConfig?: { rewards?: unknown[] };
    rewards_config?: { rewards?: unknown[] };
    assets?: Record<string, unknown>;
    colors?: { primary?: string; secondary?: string };
  };
  userStatus?: {
    enrolledAt?: string | null;
    completedAt?: string | null;
    claimedAt?: string | null;
    streamProgressSeconds?: number;
    progress?: Record<string, { value?: number }>;
    traffic_metadata_sealed?: string;
  };
  user_status?: {
    enrolled_at?: string | null;
    completed_at?: string | null;
    claimed_at?: string | null;
    progress?: Record<string, { value?: number }>;
    traffic_metadata_sealed?: string;
  };
  traffic_metadata_sealed?: string;
  application?: { id?: string; name?: string };
  messages?: Record<string, unknown>;
  task_config?: { tasks?: Record<string, DiscordTaskDef> };
  task_config_v2?: { tasks?: Record<string, DiscordTaskDef> };
  expires_at?: string;
  expiresAt?: string;
}

export interface QuestEntry {
  id: string;
  title: string;
  gameTitle: string;
  taskType: QuestTaskType | string;
  taskCode: string;
  status: QuestRunStatus;
  secondsDone: number;
  secondsNeeded: number;
  progressText: string;
  detail: string;
  error?: string;
  startedAt?: number;
  completedAt?: number;
  region?: string;
  runToken?: number;
  pausedByUser?: boolean;
}

export interface LogLine {
  ts: string;
  level: "info" | "ok" | "warn" | "err";
  msg: string;
}

export interface HeartbeatContract {
  endpoint: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  intervalMs?: number;
  maxTicks?: number;
  activityReferrer?: string;
  stopConditions?: {
    completedField?: string;
    progressField?: string;
    questTarget?: number;
  };
}

export interface AudioMetadata {
  title: string;
  artist: string;
  album: string;
}

export interface PopupSnapshot {
  ok: boolean;
  version: string;
  online: boolean;
  sequentialMode: boolean;
  keepAliveMuted: boolean;
  counts: {
    active: number;
    queued: number;
    completed: number;
    failed: number;
    paused: number;
  };
  activeTitle: string | null;
  activeProgress: string | null;
  unenrolledCount: number;
  error?: string;
}

export interface RegionItem {
  code: string;
  name: string;
  unsupported?: boolean;
}

export interface UsStateItem {
  code: string;
  name: string;
}
