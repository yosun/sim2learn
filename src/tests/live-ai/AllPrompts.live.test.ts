// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GeminiService } from '../../core/ai/GeminiService';
import { replaceWorld } from '../../core/runtime/WorldRuntime';
import skateboardWorld from '../../worlds/skateboard-incline/skateboard.world.json';
import { assertLiveModelWasUsed, runLiveAiCheck, startLiveAiBackend } from './liveAiHarness';

let stopBackend: (() => Promise<void>) | undefined;

const benchmarks = [
  'Why does an orbiting satellite not need continuous thrust?',
  "Why doesn't an electron simply fall into the nucleus?",
  'Make Fourier transforms intuitive using sound.',
  'Show me how camouflage can emerge through natural selection.',
  'Help me understand how interest rates can affect inflation.',
  'Why can resonance destroy a bridge?'
] as const;

const fingerprints = new Set<string>();

beforeAll(async () => {
  stopBackend = await startLiveAiBackend();
});

afterAll(async () => {
  await stopBackend?.();
  expect(fingerprints.size, 'Benchmark worlds collapsed into repeated/canned structures').toBeGreaterThanOrEqual(5);
});
describe('Live Gemini domain-general learning-world benchmarks', () => {
  for (const prompt of benchmarks) {
    it(`designs, compiles, and executes: ${prompt}`, () => runLiveAiCheck(prompt, async () => {
      const initialLoad = await replaceWorld(skateboardWorld);
      expect(initialLoad.success).toBe(true);

      const response = await GeminiService.processUserPrompt(
        [{ role: 'user', content: prompt }],
        initialLoad.runtime!.document,
        'gemini-3.6-flash'
      );
      assertLiveModelWasUsed(response);

      expect(response.worldIntent).toBeDefined();
      expect(response.worldIntent?.learningGoal.length).toBeGreaterThan(12);
      expect(response.worldIntent?.manipulables.length).toBeGreaterThan(0);
      expect(response.worldIntent?.observables.length).toBeGreaterThan(0);
      expect(response.worldIntent?.misconceptionTests.length).toBeGreaterThan(0);
      expect(response.newWorldDocument).toBeDefined();
      expect(response.intelligenceTrace?.fallbackUsed).toBe(false);
      expect(response.intelligenceTrace?.finalStatus).toBe('success');

      const loadResult = await replaceWorld(response.newWorldDocument!);
      expect(loadResult.success, loadResult.errors?.join(' · ')).toBe(true);
      const runtime = loadResult.runtime!;
      expect(runtime.validateProjectionParity()).toEqual({ valid: true, errors: [] });

      const entities = Object.values(runtime.document.entities);
      const capabilityTypes = entities.flatMap(entity => entity.capabilities.map(capability => capability.type));
      const hasExecutableManipulation = entities.some(entity =>
        (entity.affordances?.length ?? 0) > 0
        || entity.capabilities.some(capability =>
          (capability.type === 'simulation.causalModel' && capability.parameters.length > 0)
          || capability.type === 'logic.rules'
          || capability.type === 'physics.thruster'
        )
      );
      expect(hasExecutableManipulation, 'Intent declared a manipulation but compilation provided no typed control').toBe(true);

      for (let tick = 0; tick < 120; tick++) runtime.step(1 / 60);
      expect(runtime.validateProjectionParity().valid).toBe(true);

      const causalRelationships = entities.flatMap(entity => entity.capabilities.flatMap(capability =>
        capability.type === 'simulation.causalModel'
          ? capability.relationships.map(relationship => relationship.type)
          : []
      ));
      fingerprints.add(JSON.stringify({
        primaryMode: response.worldIntent?.representation.primaryMode,
        capabilityTypes: [...new Set(capabilityTypes)].sort(),
        causalRelationships: [...new Set(causalRelationships)].sort(),
        entityRoles: entities.map(entity => entity.name.toLowerCase()).sort()
      }));

      runtime.physics?.dispose();
      initialLoad.runtime?.physics?.dispose();
    }, 120_000));
  }
});
