// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { GeminiService } from '../core/ai/GeminiService';
import { replaceWorld } from '../core/runtime/WorldRuntime';
import { readArticulatedAssemblyMetadata } from '../core/document/schema';
import skateboardWorld from '../worlds/skateboard-incline/skateboard.world.json';

describe('Live E2E Verification across 4 Prompts', () => {
  const PROMPTS = [
    {
      name: '1. Known Good Case',
      prompt: 'Why can I jump higher on a tiny planet?',
      expectedEntities: ['planet-surface', 'jumper-1'],
      expectedVarName: 'Surface Gravity'
    },
    {
      name: '2. Underwater Astronauts',
      prompt: 'astronauts under the water',
      expectedEntities: ['fluid-medium', 'astronaut-1', 'seabed'],
      expectedVarName: 'Astronaut Mass / Ballast'
    },
    {
      name: '3. Heavy on Big Planet',
      prompt: 'why do i feel heavier on a big planet?',
      expectedEntities: ['planet-surface', 'weighing-scale', 'astronaut-1'],
      expectedVarName: 'Planetary Surface Gravity'
    },
    {
      name: '4. Standing Waves Jump Rope',
      prompt: 'standing waves using jump ropes',
      expectedEntities: ['ground-floor', 'driver-handle', 'anchor-handle', 'rope-node-1', 'rope-node-2', 'rope-node-3'],
      expectedVarName: 'Rope Tension (Stiffness)'
    },
    {
      name: '5. Chaos Pendulum Benchmark',
      prompt: 'chaos pendulum',
      expectedEntities: [],
      expectedVarName: 'Initial Angle Perturbation',
      expectedArticulatedSegments: 2
    }
  ];

  for (const item of PROMPTS) {
    it(`executes full product loop for: "${item.prompt}"`, async () => {
      console.log(`\n==========================================================`);
      console.log(`VERIFYING LIVE RUNTIME FOR: "${item.prompt}" (${item.name})`);
      console.log(`==========================================================`);

      // Initialize WorldRuntime
      const initialLoad = await replaceWorld(skateboardWorld as any);
      expect(initialLoad.success).toBe(true);

      // Process prompt via GeminiService (triggers GenerativePipeline & WorldPlanner)
      const history = [{ role: 'user' as const, content: item.prompt }];
      const response = await GeminiService.processUserPrompt(history, initialLoad.runtime!.document, 'gemini-3.6-flash');

      expect(response.newWorldDocument).toBeDefined();
      const doc = response.newWorldDocument!;
      console.log(`Produced World: "${doc.name}" (${doc.id})`);

      // Load into WorldRuntime
      const loadResult = await replaceWorld(doc);
      expect(loadResult.success).toBe(true);
      const runtime = loadResult.runtime!;

      // Verify Entity set
      const entityIds = Object.keys(runtime.document.entities);
      console.log(`Loaded ${entityIds.length} Entities:`, entityIds);
      for (const expectedId of item.expectedEntities) {
        expect(entityIds).toContain(expectedId);
      }
      if ('expectedArticulatedSegments' in item && typeof item.expectedArticulatedSegments === 'number') {
        const assemblies = readArticulatedAssemblyMetadata(runtime.document.metadata?.articulatedAssemblies);
        expect(assemblies).toHaveLength(2);
        expect(assemblies[0].linkEntityIds).toHaveLength(item.expectedArticulatedSegments);
      }

      // Verify Manipulable Variables
      const vars = runtime.document.metadata?.manipulableVariables as any[];
      expect(vars).toBeDefined();
      expect(vars.length).toBeGreaterThan(0);
      console.log(`Manipulable Variables:`, vars.map(v => `${v.name} (${v.property})`));
      const targetVar = vars.find(v => v.name === item.expectedVarName);
      expect(targetVar).toBeDefined();

      // Step physics for 60 frames to verify simulation stability
      runtime.start();
      for (let tick = 0; tick < 60; tick++) {
        if (runtime.physics) {
          runtime.physics.step(1 / 60);
        }
      }

      // Verify projection parity
      const parity = runtime.validateProjectionParity();
      expect(parity.valid).toBe(true);
      console.log(`Projection Parity Validated (100% synchronized).`);

      runtime.stop();
    });
  }
});
