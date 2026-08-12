// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { aggregateChatInteractions } from '../core/admin/logAggregator';
import { AdminPanel } from '../ui/AdminPanel';
import type { BaseLogEvent } from '../core/logging/events';

// Mock fetch for /__api/logs
(globalThis as any).fetch = vi.fn();

describe('Admin Panel & Log Aggregator', () => {
  const sampleEvents: BaseLogEvent[] = [
    {
      event: 'ai.prompt.submit',
      channel: 'ai',
      level: 'info',
      timestamp: '2026-08-04T17:00:10.000Z',
      data: {
        promptText: 'add a bouncing ball',
        promptLength: 19,
        model: 'gemini-3.6-flash',
        isQuickPrompt: false,
      },
    },
    {
      event: 'ai.response.received',
      channel: 'ai',
      level: 'info',
      timestamp: '2026-08-04T17:00:10.200Z',
      data: {
        promptText: 'add a bouncing ball',
        latencyMs: 200,
        responseType: 'command',
        model: 'gemini-3.6-flash',
        commandType: 'entity.create',
        usedFallback: true,
      },
    },
    {
      event: 'ai.response.applied',
      channel: 'ai',
      level: 'info',
      timestamp: '2026-08-04T17:00:10.202Z',
      data: {
        promptText: 'add a bouncing ball',
        responseType: 'command',
        commandType: 'entity.create',
        success: true,
      },
    },
    {
      event: 'command.execute.entityCreate',
      channel: 'command',
      level: 'info',
      timestamp: '2026-08-04T17:00:10.203Z',
      data: {
        entityId: 'ball-1',
        entityName: 'Bouncing Ball',
      },
    },
    // Failed prompt event
    {
      event: 'ai.prompt.submit',
      channel: 'ai',
      level: 'info',
      timestamp: '2026-08-04T17:05:00.000Z',
      data: {
        promptText: 'invalid prompt causing error',
        promptLength: 28,
        model: 'gemini-3.6-flash',
        isQuickPrompt: false,
      },
    },
    {
      event: 'ai.response.error',
      channel: 'ai',
      level: 'error',
      timestamp: '2026-08-04T17:05:00.500Z',
      data: {
        promptText: 'invalid prompt causing error',
        errorType: 'API_KEY_MISSING',
        errorMessage: 'Invalid or missing API key',
        model: 'gemini-3.6-flash',
        promptLength: 28,
      },
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis.fetch as any).mockResolvedValue({
      ok: true,
      json: async () => sampleEvents,
    });
  });

  it('aggregates log events into correlated chat records and metrics correctly', () => {
    const { records, metrics } = aggregateChatInteractions(sampleEvents);

    expect(records.length).toBe(2);
    expect(metrics.totalPrompts).toBe(2);
    expect(metrics.successCount).toBe(1);
    expect(metrics.errorCount).toBe(1);
    expect(metrics.fallbackCount).toBe(1);
    expect(metrics.successRate).toBe(50); // 1 out of 2 success
    expect(metrics.avgLatencyMs).toBe(200);

    const ballRecord = records.find(r => r.promptText === 'add a bouncing ball');
    expect(ballRecord).toBeDefined();
    expect(ballRecord?.status).toBe('fallback');
    expect(ballRecord?.commandType).toBe('entity.create');
    expect(ballRecord?.entityName).toBe('Bouncing Ball');
    expect(ballRecord?.entityIds).toContain('ball-1');
    expect(ballRecord?.rawEvents.length).toBe(4);

    const errorRecord = records.find(r => r.promptText === 'invalid prompt causing error');
    expect(errorRecord).toBeDefined();
    expect(errorRecord?.status).toBe('error');
    expect(errorRecord?.errorMessage).toContain('Invalid or missing API key');
  });

  it('renders Admin Panel component and displays metrics and records', async () => {
    const onClose = vi.fn();
    render(<AdminPanel onClose={onClose} />);

    // Check header title
    expect(screen.getByText(/Platform Admin & AI Request Tracker/i)).toBeDefined();

    // Wait for disk fetch
    await waitFor(() => {
      expect(screen.getByText('add a bouncing ball')).toBeDefined();
    });

    // Check metrics rendered
    expect(screen.getByText('50%')).toBeDefined(); // Success rate

    // Expand row to view Generated AI Payload
    const promptRow = screen.getByText('add a bouncing ball');
    fireEvent.click(promptRow);
    expect(screen.getByText(/Generated AI Payload \/ Result JSON/i)).toBeDefined();

    // Test tab navigation
    const streamTab = screen.getByText('Live Log Stream');
    fireEvent.click(streamTab);
    expect(screen.getAllByText('ai.prompt.submit').length).toBeGreaterThan(0);

    const analyticsTab = screen.getByText('Models & Command Analytics');
    fireEvent.click(analyticsTab);
    expect(screen.getByText('Model Usage Distribution')).toBeDefined();

    // Close panel
    const closeBtn = screen.getByTitle('Close Admin Panel');
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalled();
  });
});
