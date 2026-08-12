/**
 * Structured logging event types for the Spatial Notebook.
 * 
 * Every log event is a typed object — not a string message.
 * This enables downstream filtering, analytics, and replay.
 */

// ─── Log Channels ─────────────────────────────────────────────
export type LogChannel =
  | 'command'
  | 'ai'
  | 'world'
  | 'module'
  | 'scene'
  | 'ui'
  | 'session'
  | 'error';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

// ─── Base Event ────────────────────────────────────────────────
export interface BaseLogEvent {
  /** Unique event name (e.g. 'command.commit') */
  event: string;
  /** ISO timestamp */
  timestamp: string;
  /** Channel for filtering */
  channel: LogChannel;
  /** Severity */
  level: LogLevel;
  /** Structured payload */
  data: Record<string, unknown>;
}

// ─── Command Events ────────────────────────────────────────────
export interface CommandCommitEvent extends BaseLogEvent {
  event: 'command.commit';
  channel: 'command';
  data: {
    commandType: string;
    revision: number;
    transactionId: string;
    entityIds?: string[];
  };
}

export interface CommandUndoEvent extends BaseLogEvent {
  event: 'command.undo';
  channel: 'command';
  data: {
    commandType: string;
    revision: number;
    transactionId: string;
    timeSinceCommitMs?: number;
  };
}

export interface CommandRedoEvent extends BaseLogEvent {
  event: 'command.redo';
  channel: 'command';
  data: {
    commandType: string;
    revision: number;
    transactionId: string;
  };
}

// ─── AI Events ─────────────────────────────────────────────────
export interface AIPromptSubmitEvent extends BaseLogEvent {
  event: 'ai.prompt.submit';
  channel: 'ai';
  data: {
    promptText?: string;
    promptLength: number;
    model: string;
    isQuickPrompt: boolean;
    quickPromptLabel?: string;
  };
}

export interface AIResponseReceivedEvent extends BaseLogEvent {
  event: 'ai.response.received';
  channel: 'ai';
  data: {
    promptText?: string;
    latencyMs: number;
    responseType: 'world_document' | 'command' | 'text' | 'error';
    model: string;
    commandType?: string;
    usedFallback: boolean;
  };
}

export interface AIResponseAppliedEvent extends BaseLogEvent {
  event: 'ai.response.applied';
  channel: 'ai';
  data: {
    promptText?: string;
    responseType: 'world_document' | 'command';
    commandType?: string;
    entityIds?: string[];
    success: boolean;
    errorMessage?: string;
  };
}

export interface AIResponseErrorEvent extends BaseLogEvent {
  event: 'ai.response.error';
  channel: 'ai';
  data: {
    promptText?: string;
    errorType: string;
    errorMessage: string;
    model: string;
    promptLength: number;
  };
}

// ─── World Lifecycle Events ────────────────────────────────────
export interface WorldLoadStartEvent extends BaseLogEvent {
  event: 'world.load.start';
  channel: 'world';
  data: {
    worldId?: string;
    schemaVersion?: string;
    entityCount?: number;
  };
}

export interface WorldLoadSuccessEvent extends BaseLogEvent {
  event: 'world.load.success';
  channel: 'world';
  data: {
    worldId?: string;
    worldName?: string;
    entityCount: number;
    loadDurationMs: number;
    normalizationNoticeCount: number;
  };
}

export interface WorldLoadFailEvent extends BaseLogEvent {
  event: 'world.load.fail';
  channel: 'world';
  data: {
    failedStage: 'migrate' | 'validate' | 'semantic' | 'normalize' | 'create' | 'parity';
    errors: string[];
    durationMs: number;
  };
}

export interface WorldPlayEvent extends BaseLogEvent {
  event: 'world.play';
  channel: 'world';
  data: {
    entityCount: number;
  };
}

export interface WorldPauseEvent extends BaseLogEvent {
  event: 'world.pause';
  channel: 'world';
  data: {
    playDurationMs: number;
    entityCount: number;
  };
}

export interface WorldResetEvent extends BaseLogEvent {
  event: 'world.reset';
  channel: 'world';
  data: {
    entityCount: number;
  };
}

export interface WorldSelfHealingEvent extends BaseLogEvent {
  event: 'world.selfHealing.rollback' | 'world.selfHealing.tripped';
  channel: 'world';
  data: {
    entityId: string;
    corruptedProperty: string;
    reason: string;
    consecutiveRollbacks: number;
  };
}

// ─── Module Events ─────────────────────────────────────────────
export interface ModuleInstallEvent extends BaseLogEvent {
  event: 'module.install';
  channel: 'module';
  data: {
    moduleId: string;
    installationId: string;
    bindings: Record<string, string>;
    author?: string;
  };
}

export interface ModuleUninstallEvent extends BaseLogEvent {
  event: 'module.uninstall';
  channel: 'module';
  data: {
    moduleId: string;
    installationId: string;
  };
}

export interface ModuleErrorEvent extends BaseLogEvent {
  event: 'module.error';
  channel: 'module';
  data: {
    moduleId: string;
    errorType: string;
    errorMessage: string;
  };
}

// ─── Session Events ────────────────────────────────────────────
export interface SessionStartEvent extends BaseLogEvent {
  event: 'session.start';
  channel: 'session';
  data: {
    sessionId: string;
    userAgent: string;
    viewportWidth: number;
    viewportHeight: number;
  };
}

export interface SessionHeartbeatEvent extends BaseLogEvent {
  event: 'session.heartbeat';
  channel: 'session';
  data: {
    sessionId: string;
    entityCount: number;
    isPlaying: boolean;
    commandCount: number;
    aiPromptCount: number;
    uptimeSeconds: number;
  };
}

// ─── Error Events ──────────────────────────────────────────────
export interface ValidationErrorEvent extends BaseLogEvent {
  event: 'validation.schema.fail' | 'validation.crossRef.fail';
  channel: 'error';
  data: {
    entityId?: string;
    field?: string;
    expected?: string;
    actual?: string;
    message: string;
  };
}

export interface PipelineNoticeEvent extends BaseLogEvent {
  event: 'pipeline.normalization.notice';
  channel: 'error';
  data: {
    noticeType: string;
    entityId?: string;
    field?: string;
    message: string;
  };
}

// ─── Union Type ────────────────────────────────────────────────
export type LogEvent =
  | CommandCommitEvent
  | CommandUndoEvent
  | CommandRedoEvent
  | AIPromptSubmitEvent
  | AIResponseReceivedEvent
  | AIResponseAppliedEvent
  | AIResponseErrorEvent
  | WorldLoadStartEvent
  | WorldLoadSuccessEvent
  | WorldLoadFailEvent
  | WorldPlayEvent
  | WorldPauseEvent
  | WorldResetEvent
  | WorldSelfHealingEvent
  | ModuleInstallEvent
  | ModuleUninstallEvent
  | ModuleErrorEvent
  | SessionStartEvent
  | SessionHeartbeatEvent
  | ValidationErrorEvent
  | PipelineNoticeEvent;
