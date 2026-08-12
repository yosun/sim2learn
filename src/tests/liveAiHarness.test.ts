import { describe, expect, it } from 'vitest';
import {
  assertLiveModelWasUsed,
  requireLiveAiApiKey,
  runLiveAiCheck
} from './live-ai/liveAiHarness';

describe('live AI diagnostic harness', () => {
  it('reports missing credentials as live-test configuration, not a core regression', () => {
    expect(requireLiveAiApiKey).toThrow(/\[LIVE_AI_CONFIGURATION\].*test:live-ai/);
  });

  it('labels provider and network failures explicitly', async () => {
    await expect(runLiveAiCheck('network fixture', async () => {
      throw new TypeError('fetch failed: provider unavailable');
    })).rejects.toThrow(/\[LIVE_AI_NETWORK_OR_PROVIDER\]/);
  });

  it('labels model response drift separately from network failure', async () => {
    await expect(runLiveAiCheck('response fixture', async () => {
      throw new Error('expected canonical world document');
    })).rejects.toThrow(/\[LIVE_AI_MODEL_RESPONSE_NONDETERMINISM\]/);
  });

  it('detects a product fallback in an ostensibly live check', () => {
    expect(() => assertLiveModelWasUsed({ usedFallback: true })).toThrow(/\[LIVE_AI_MODEL_FALLBACK\]/);
  });
});
