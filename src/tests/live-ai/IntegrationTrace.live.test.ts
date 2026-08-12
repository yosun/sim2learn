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

describe('Live Gemini integration trace', () => {
  it('completes Prompt → World → Execute → Observe → Modify', () => runLiveAiCheck('tiny-planet integration trace', async () => {
    const initialLoad = await replaceWorld(skateboardWorld);
    expect(initialLoad.success).toBe(true);
    const initialRuntime = initialLoad.runtime!;

    const response = await GeminiService.processUserPrompt(
      [{ role: 'user', content: 'Why can I jump higher on a tiny planet?' }],
      initialRuntime.document,
      'gemini-3.6-flash'
    );
    assertLiveModelWasUsed(response);

    expect(response.newWorldDocument).toBeDefined();
    expect(response.plan).toBeDefined();
    const newDocument = response.newWorldDocument!;
    expect(newDocument.schemaVersion).toBe('0.2.0');

    const variables = newDocument.metadata?.manipulableVariables as Array<{
      id: string;
      name: string;
      property: string;
      initialValue: number;
    }>;
    const gravityVariable = variables.find(variable => variable.property === 'gravityScale' || variable.id.includes('gravity'));
    expect(gravityVariable?.name).toBe('Surface Gravity');

    const loadResult = await replaceWorld(newDocument);
    expect(loadResult.success).toBe(true);
    const runtime = loadResult.runtime!;
    expect(runtime.validateProjectionParity().valid).toBe(true);

    runtime.start();
    for (let tick = 0; tick < 60; tick++) runtime.physics?.step(1 / 60);
    const lowGravityHeight = runtime.physics?.getPhysicsState('jumper-1')?.position[1] ?? 0;
    expect(lowGravityHeight).toBeGreaterThan(0.5);

    gravityVariable!.initialValue = 20;
    if (runtime.document.regimeConfig) runtime.document.regimeConfig.gravity = [0, -20, 0];
    const physicsWorld = runtime.physics?.world;
    if (physicsWorld) physicsWorld.gravity = { x: 0, y: -20, z: 0 };

    runtime.physics?.reset();
    runtime.physics?.reconcile(runtime.document);
    for (let tick = 0; tick < 60; tick++) runtime.physics?.step(1 / 60);
    const highGravityHeight = runtime.physics?.getPhysicsState('jumper-1')?.position[1] ?? 0;
    expect(highGravityHeight).toBeLessThan(lowGravityHeight);
    runtime.stop();
  }));
});
