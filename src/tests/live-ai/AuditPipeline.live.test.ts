import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GenerativePipeline } from '../../core/ai/GenerativePipeline';
import { WorldPlanner } from '../../core/ai/WorldPlanner';
import { runLiveAiCheck, startLiveAiBackend } from './liveAiHarness';

let stopBackend: (() => Promise<void>) | undefined;

beforeAll(async () => {
  stopBackend = await startLiveAiBackend();
});

afterAll(async () => {
  await stopBackend?.();
});

const livePrompts = [
  'What would happen to a suited human submerged in a dense liquid?',
  'Why would the same person weigh more somewhere with much stronger surface gravity?',
  'Show transverse resonance on a flexible cord fixed at one end and driven at the other.',
  'Can a person float beneath the surface instead of sinking?',
  'What changes if I tighten a vibrating rope?',
  'An astronaut attached to a spring underwater.',
  'A jump rope experiment on a low-gravity moon.',
  'Compare standing waves in two ropes with different tension.',
  'Show buoyancy on a high-gravity planet.',
  'Put a floating person in a dense liquid and tether them to the floor with something elastic.'
];

describe('Live Gemini generative pipeline audit', () => {
  for (const prompt of livePrompts) {
    it(`generates a validated world for: ${prompt}`, () => runLiveAiCheck(prompt, async () => {
      const fallbackSpy = vi.spyOn(WorldPlanner, 'parseCompositionalIntent');
      try {
        const result = await GenerativePipeline.generateWorld(prompt, 'server', 'gemini-3.6-flash');
        if (fallbackSpy.mock.calls.length > 0) {
          throw new Error('[LIVE_AI_MODEL_FALLBACK] Gemini planning failed or returned an invalid response, so the local semantic planner took over.');
        }
        expect(result.success, result.errors?.join('; ')).toBe(true);
        expect(result.plan).toBeDefined();
        expect(result.document).toBeDefined();
        expect(result.plan!.entities.length).toBeGreaterThan(0);
      } finally {
        fallbackSpy.mockRestore();
      }
    }));
  }
});
