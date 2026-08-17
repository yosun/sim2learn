// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WorldIntelligenceGatewayClient,
  WorldIntelligenceGatewayError
} from './WorldIntelligenceGatewayClient';

afterEach(() => vi.restoreAllMocks());

describe('WorldIntelligenceGatewayClient error correlation', () => {
  it('preserves the backend request ID on structured gateway errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      error: {
        code: 'GEMINI_OPERATION_FAILED',
        message: 'respondToWorldRequest failed',
        requestId: 'backend-request-123'
      }
    }), { status: 502, headers: { 'Content-Type': 'application/json' } })));

    let thrown: unknown;
    try {
      await WorldIntelligenceGatewayClient.status();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(WorldIntelligenceGatewayError);
    expect(thrown).toMatchObject({
      code: 'GEMINI_OPERATION_FAILED',
      requestId: 'backend-request-123',
      message: 'GEMINI_OPERATION_FAILED: respondToWorldRequest failed'
    });
  });
});
