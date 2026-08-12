import type { BaseLogEvent } from '../logging/events';

export interface ChatInteractionRecord {
  id: string;
  timestamp: string;
  promptText: string;
  promptLength: number;
  isQuickPrompt: boolean;
  quickPromptLabel?: string;
  model: string;
  latencyMs?: number;
  status: 'success' | 'fallback' | 'error' | 'pending';
  responseType?: 'command' | 'world_document' | 'text' | 'error';
  commandType?: string;
  usedFallback: boolean;
  entityIds?: string[];
  entityName?: string;
  errorMessage?: string;
  generatedPayload?: unknown;
  rawEvents: BaseLogEvent[];
}

export interface AdminMetrics {
  totalPrompts: number;
  successCount: number;
  fallbackCount: number;
  errorCount: number;
  successRate: number; // percentage (0 - 100)
  avgLatencyMs: number;
  modelBreakdown: Record<string, number>;
  commandTypeBreakdown: Record<string, number>;
}

/**
 * Aggregates structured log events from disk and memory into individual user chat requests,
 * AI generated results, execution statuses, and platform metrics.
 */
export function aggregateChatInteractions(events: BaseLogEvent[]): {
  records: ChatInteractionRecord[];
  metrics: AdminMetrics;
} {
  const recordsMap = new Map<string, ChatInteractionRecord>();
  const recordsList: ChatInteractionRecord[] = [];

  // Sort events chronologically
  const sortedEvents = [...events].sort((a, b) => {
    return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
  });

  let currentRecord: ChatInteractionRecord | null = null;

  for (let i = 0; i < sortedEvents.length; i++) {
    const ev = sortedEvents[i];

    if (ev.event === 'ai.prompt.submit') {
      const data = ev.data || {};
      const promptText = (data.promptText as string) || (data.promptLength ? `[Prompt ${data.promptLength} chars]` : 'User Prompt');
      const recordId = `prompt-${ev.timestamp}-${Math.random().toString(36).substring(2, 7)}`;

      currentRecord = {
        id: recordId,
        timestamp: ev.timestamp,
        promptText,
        promptLength: typeof data.promptLength === 'number' ? data.promptLength : promptText.length,
        isQuickPrompt: Boolean(data.isQuickPrompt),
        quickPromptLabel: data.quickPromptLabel as string | undefined,
        model: (data.model as string) || 'gemini-3.6-flash',
        status: 'pending',
        usedFallback: false,
        rawEvents: [ev],
      };

      recordsMap.set(recordId, currentRecord);
      recordsList.push(currentRecord);
    } else if (ev.channel === 'ai' || ev.channel === 'command' || ev.event.startsWith('world.load')) {
      // Correlate with current pending record or match by timestamp / promptText
      let targetRecord = currentRecord;

      // If current record is already finished or timestamp diff > 10 seconds, check if prompt matches
      if (ev.data && typeof ev.data.promptText === 'string' && ev.data.promptText) {
        const matching = recordsList.slice().reverse().find(r => r.promptText === ev.data.promptText);
        if (matching) {
          targetRecord = matching;
        }
      }

      if (targetRecord) {
        targetRecord.rawEvents.push(ev);

        const d = ev.data || {};

        if (d.payload) {
          targetRecord.generatedPayload = d.payload;
        } else if (d.command) {
          targetRecord.generatedPayload = d.command;
        } else if (d.generatedPayload) {
          targetRecord.generatedPayload = d.generatedPayload;
        }

        if (ev.event === 'ai.response.received') {
          if (d.responseType) targetRecord.responseType = d.responseType as any;
          if (d.model) targetRecord.model = d.model as string;
          if (d.commandType) targetRecord.commandType = d.commandType as string;
          if (typeof d.latencyMs === 'number') targetRecord.latencyMs = d.latencyMs;
          if (Boolean(d.usedFallback)) {
            targetRecord.usedFallback = true;
            if (targetRecord.status === 'pending') targetRecord.status = 'fallback';
          } else if (targetRecord.status === 'pending') {
            targetRecord.status = 'success';
          }
        } else if (ev.event === 'ai.response.applied') {
          if (d.commandType) targetRecord.commandType = d.commandType as string;
          if (Array.isArray(d.entityIds)) targetRecord.entityIds = d.entityIds as string[];
          if (d.success === false) {
            targetRecord.status = 'error';
            targetRecord.errorMessage = (d.errorMessage as string) || 'Failed to apply AI response';
          } else if (targetRecord.status === 'pending') {
            targetRecord.status = targetRecord.usedFallback ? 'fallback' : 'success';
          }
        } else if (ev.event === 'ai.response.error') {
          targetRecord.status = 'error';
          targetRecord.errorMessage = (d.errorMessage as string) || (d.errorType as string) || 'AI generation failed';
        } else if (ev.event === 'command.execute.entityCreate') {
          if (d.entityId && !targetRecord.entityIds?.includes(d.entityId as string)) {
            targetRecord.entityIds = [...(targetRecord.entityIds || []), d.entityId as string];
          }
          if (d.entityName) {
            targetRecord.entityName = d.entityName as string;
          }
        }
      }
    }
  }

  // Final status cleanup & payload fallback reconstruction for pending or completed records
  for (const record of recordsList) {
    if (record.status === 'pending') {
      if (record.errorMessage) {
        record.status = 'error';
      } else if (record.usedFallback) {
        record.status = 'fallback';
      } else {
        record.status = 'success';
      }
    }

    // Reconstruct payload representation from rawEvents if not explicitly attached
    if (!record.generatedPayload) {
      const commitEvent = record.rawEvents.find(e => e.event === 'command.commit');
      const createEvent = record.rawEvents.find(e => e.event.startsWith('command.execute.'));
      const worldLoadEvent = record.rawEvents.find(e => e.event === 'world.load.success');

      if (commitEvent || createEvent) {
        record.generatedPayload = {
          commandType: record.commandType || (commitEvent?.data as any)?.commandType || 'entity.create',
          revision: (commitEvent?.data as any)?.revision ?? 1,
          transactionId: (commitEvent?.data as any)?.transactionId,
          targetEntity: {
            id: (createEvent?.data as any)?.entityId || record.entityIds?.[0],
            name: record.entityName || (createEvent?.data as any)?.entityName,
          },
          status: record.status,
          usedFallback: record.usedFallback,
        };
      } else if (worldLoadEvent) {
        record.generatedPayload = {
          responseType: 'world_document',
          worldId: (worldLoadEvent.data as any)?.worldId,
          worldName: (worldLoadEvent.data as any)?.worldName,
          entityCount: (worldLoadEvent.data as any)?.entityCount,
        };
      } else if (record.errorMessage) {
        record.generatedPayload = {
          error: record.errorMessage,
          status: record.status,
          model: record.model,
        };
      }
    }
  }

  // Sort records newest first for display
  recordsList.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  // Calculate global metrics
  const totalPrompts = recordsList.length;
  let successCount = 0;
  let fallbackCount = 0;
  let errorCount = 0;
  let totalLatencyMs = 0;
  let latencyRecordedCount = 0;

  const modelBreakdown: Record<string, number> = {};
  const commandTypeBreakdown: Record<string, number> = {};

  for (const record of recordsList) {
    if (record.status === 'error') {
      errorCount++;
    } else if (record.status === 'fallback' || record.usedFallback) {
      fallbackCount++;
      successCount++; // Fallbacks still executed a valid response
    } else {
      successCount++;
    }

    if (typeof record.latencyMs === 'number') {
      totalLatencyMs += record.latencyMs;
      latencyRecordedCount++;
    }

    const modelKey = record.model || 'Unknown';
    modelBreakdown[modelKey] = (modelBreakdown[modelKey] || 0) + 1;

    if (record.commandType) {
      commandTypeBreakdown[record.commandType] = (commandTypeBreakdown[record.commandType] || 0) + 1;
    }
  }

  const successRate = totalPrompts > 0 ? Math.round((successCount / totalPrompts) * 100) : 100;
  const avgLatencyMs = latencyRecordedCount > 0 ? Math.round(totalLatencyMs / latencyRecordedCount) : 0;

  return {
    records: recordsList,
    metrics: {
      totalPrompts,
      successCount,
      fallbackCount,
      errorCount,
      successRate,
      avgLatencyMs,
      modelBreakdown,
      commandTypeBreakdown,
    },
  };
}
