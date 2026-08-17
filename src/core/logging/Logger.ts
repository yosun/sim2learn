/**
 * Structured Logger for the Spatial Notebook.
 * 
 * Features:
 * - Typed, structured events (not string messages)
 * - Log levels gated by runtime config (debug in dev, warn in prod)
 * - Channel filtering — toggle 'ai' or 'scene' logging independently
 * - Ring buffer — keeps last N events in memory for diagnostics export
 * - Pluggable sinks — console for now, analytics later
 * - Session tracking with auto-generated session IDs
 */

import type { LogChannel, LogLevel, BaseLogEvent } from './events';

// ─── Sink Interface ────────────────────────────────────────────
export interface LogSink {
  write(event: BaseLogEvent): void;
}

// ─── Console Sink ──────────────────────────────────────────────
const CHANNEL_COLORS: Record<LogChannel, string> = {
  command: '#6366f1',  // indigo
  ai: '#a855f7',      // purple
  world: '#06b6d4',   // cyan
  module: '#f59e0b',   // amber
  scene: '#10b981',    // emerald
  ui: '#ec4899',       // pink
  session: '#64748b',  // slate
  error: '#ef4444',    // red
};

export class ConsoleSink implements LogSink {
  write(event: BaseLogEvent): void {
    const color = CHANNEL_COLORS[event.channel] || '#888';
    const prefix = `%c[${event.channel}]%c ${event.event}`;
    const styles = [`color: ${color}; font-weight: bold`, 'color: inherit'];

    const consoleFn =
      event.level === 'error' ? console.error :
      event.level === 'warn' ? console.warn :
      event.level === 'debug' ? console.debug :
      console.log;

    consoleFn(prefix, ...styles, event.data);
  }
}

// ─── Dev Server HTTP Disk Sink ──────────────────────────────────
export class DevServerHttpSink implements LogSink {
  private queue: BaseLogEvent[] = [];
  private flushTimer: any = null;
  private endpoint = '/__api/log';

  write(event: BaseLogEvent): void {
    if (typeof window === 'undefined') return;
    this.queue.push(event);

    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flush(), 1000);
    }
  }

  private flush(): void {
    this.flushTimer = null;
    if (this.queue.length === 0) return;

    const payload = [...this.queue];
    this.queue = [];

    fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {
      // Re-queue failed events
      this.queue.unshift(...payload);
    });
  }
}

// ─── Log Level Priority ────────────────────────────────────────
const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

// ─── Logger Configuration ──────────────────────────────────────
export interface LoggerConfig {
  /** Minimum level to emit. Events below this level are discarded. */
  minLevel: LogLevel;
  /** Channels to enable. Empty set = all channels enabled. */
  enabledChannels: Set<LogChannel>;
  /** Max events to keep in the ring buffer. */
  ringBufferSize: number;
}

const DEFAULT_CONFIG: LoggerConfig = {
  minLevel: 'debug',
  enabledChannels: new Set<LogChannel>(),
  ringBufferSize: 500,
};

// ─── Logger Class ──────────────────────────────────────────────
export class Logger {
  private config: LoggerConfig;
  private sinks: LogSink[] = [];
  private ringBuffer: BaseLogEvent[] = [];
  private sessionId: string;
  private sessionStartTime: number;

  // Counters for session heartbeat
  public commandCount = 0;
  public aiPromptCount = 0;

  constructor(config: Partial<LoggerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    if (config.enabledChannels) {
      this.config.enabledChannels = new Set(config.enabledChannels);
    }
    this.sessionId = this.generateSessionId();
    this.sessionStartTime = Date.now();
  }

  // ─── Sink Management ──────────────────────────────────────
  addSink(sink: LogSink): void {
    this.sinks.push(sink);
  }

  removeSink(sink: LogSink): void {
    const idx = this.sinks.indexOf(sink);
    if (idx !== -1) this.sinks.splice(idx, 1);
  }

  // ─── Configuration ────────────────────────────────────────
  setMinLevel(level: LogLevel): void {
    this.config.minLevel = level;
  }

  enableChannel(channel: LogChannel): void {
    this.config.enabledChannels.add(channel);
  }

  disableChannel(channel: LogChannel): void {
    this.config.enabledChannels.delete(channel);
  }

  enableAllChannels(): void {
    this.config.enabledChannels.clear();
  }

  // ─── Core Logging Methods ─────────────────────────────────
  debug(channel: LogChannel, event: string, data: Record<string, unknown> = {}): void {
    this.emit({ event, channel, level: 'debug', data, timestamp: new Date().toISOString() });
  }

  info(channel: LogChannel, event: string, data: Record<string, unknown> = {}): void {
    this.emit({ event, channel, level: 'info', data, timestamp: new Date().toISOString() });
  }

  warn(channel: LogChannel, event: string, data: Record<string, unknown> = {}): void {
    this.emit({ event, channel, level: 'warn', data, timestamp: new Date().toISOString() });
  }

  error(channel: LogChannel, event: string, data: Record<string, unknown> = {}): void {
    this.emit({ event, channel, level: 'error', data, timestamp: new Date().toISOString() });
  }

  // ─── Ring Buffer Access ───────────────────────────────────
  /** Get the last N events from the ring buffer. */
  getRecentEvents(count?: number): BaseLogEvent[] {
    if (!count) return [...this.ringBuffer];
    return this.ringBuffer.slice(-count);
  }

  /** Get events filtered by channel. */
  getEventsByChannel(channel: LogChannel): BaseLogEvent[] {
    return this.ringBuffer.filter(e => e.channel === channel);
  }

  /** Export all buffered events as a JSON string for diagnostics. */
  exportDiagnostics(): string {
    return JSON.stringify({
      sessionId: this.sessionId,
      exportedAt: new Date().toISOString(),
      uptimeSeconds: (Date.now() - this.sessionStartTime) / 1000,
      eventCount: this.ringBuffer.length,
      events: this.ringBuffer,
    }, null, 2);
  }

  /** Clear the ring buffer. */
  clearBuffer(): void {
    this.ringBuffer = [];
  }

  // ─── Session Info ─────────────────────────────────────────
  getSessionId(): string {
    return this.sessionId;
  }

  getUptimeSeconds(): number {
    return (Date.now() - this.sessionStartTime) / 1000;
  }

  // ─── Internal ─────────────────────────────────────────────
  private emit(event: BaseLogEvent): void {
    // Level gate
    if (LEVEL_PRIORITY[event.level] < LEVEL_PRIORITY[this.config.minLevel]) {
      return;
    }

    // Channel gate (empty set = all channels enabled)
    if (this.config.enabledChannels.size > 0 && !this.config.enabledChannels.has(event.channel)) {
      return;
    }

    // Ring buffer
    this.ringBuffer.push(event);
    if (this.ringBuffer.length > this.config.ringBufferSize) {
      this.ringBuffer.shift();
    }

    // Dispatch to sinks
    for (const sink of this.sinks) {
      try {
        sink.write(event);
      } catch {
        // Sinks must not break the application
      }
    }
  }

  private generateSessionId(): string {
    // Compact, human-readable session ID: timestamp + random suffix
    const ts = Date.now().toString(36);
    const rand = Math.random().toString(36).substring(2, 6);
    return `s-${ts}-${rand}`;
  }
}

// ─── Singleton Instance ────────────────────────────────────────
// The global logger for the application. Import and use directly.
export const logger = new Logger();
logger.addSink(new ConsoleSink());

// Expose development diagnostics and persist local browser logs only in Vite development.
if (typeof window !== 'undefined' && import.meta.env.DEV) {
  logger.addSink(new DevServerHttpSink());
  (window as any).__logger = logger;
}
