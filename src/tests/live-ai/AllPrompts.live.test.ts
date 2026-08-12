// @vitest-environment jsdom
import { afterAll, describe, expect, it } from 'vitest';
import { GeminiService } from '../../core/ai/GeminiService';
import { replaceWorld } from '../../core/runtime/WorldRuntime';
import skateboardWorld from '../../worlds/skateboard-incline/skateboard.world.json';
import { assertLiveModelWasUsed, requireLiveAiApiKey, runLiveAiCheck } from './liveAiHarness';

const apiKey = requireLiveAiApiKey();
(globalThis as typeof globalThis & { GEMINI_API_KEY?: string }).GEMINI_API_KEY = apiKey;

afterAll(() => {
  delete (globalThis as typeof globalThis & { GEMINI_API_KEY?: string }).GEMINI_API_KEY;
});

describe('Live Gemini product loop across representative prompts', () => {
  const prompts = [
    {
      name: 'Known good case',
      prompt: 'Why can I jump higher on a tiny planet?',
      expectedEntities: ['planet-surface', 'jumper-1'],
      expectedVarName: 'Surface Gravity'
    },
    {
      name: 'Underwater astronauts',
      prompt: 'astronauts under the water',
      expectedEntities: ['fluid-medium', 'astronaut-1', 'seabed'],
      expectedVarName: 'Astronaut Mass / Ballast'
    },
    {
      name: 'Heavy on big planet',
      prompt: 'why do i feel heavier on a big planet?',
      expectedEntities: ['planet-surface', 'weighing-scale', 'astronaut-1'],
      expectedVarName: 'Planetary Surface Gravity'
    },
    {
      name: 'Standing waves jump rope',
      prompt: 'standing waves using jump ropes',
      expectedEntities: ['ground-floor', 'driver-handle', 'anchor-handle', 'rope-node-1', 'rope-node-2', 'rope-node-3'],
      expectedVarName: 'Rope Tension (Stiffness)'
    }
  ];

  for (const item of prompts) {
    it(`executes Prompt → World → Runtime for ${item.name}`, () => runLiveAiCheck(item.name, async () => {
      const initialLoad = await replaceWorld(skateboardWorld);
      expect(initialLoad.success).toBe(true);

      const history = [{ role: 'user' as const, content: item.prompt }];
      const response = await GeminiService.processUserPrompt(history, initialLoad.runtime!.document, 'gemini-3.6-flash');
      assertLiveModelWasUsed(response);

      expect(response.newWorldDocument).toBeDefined();
      const loadResult = await replaceWorld(response.newWorldDocument!);
      expect(loadResult.success).toBe(true);
      const runtime = loadResult.runtime!;

      const entityIds = Object.keys(runtime.document.entities);
      for (const expectedId of item.expectedEntities) expect(entityIds).toContain(expectedId);

      const variables = runtime.document.metadata?.manipulableVariables;
      expect(Array.isArray(variables)).toBe(true);
      expect((variables as Array<{ name?: string }>).some(variable => variable.name === item.expectedVarName)).toBe(true);

      runtime.start();
      for (let tick = 0; tick < 60; tick++) runtime.physics?.step(1 / 60);
      expect(runtime.validateProjectionParity().valid).toBe(true);
      runtime.stop();
    }));
  }
});
