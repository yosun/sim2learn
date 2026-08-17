// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GeminiService } from '../../core/ai/GeminiService';
import { replaceWorld } from '../../core/runtime/WorldRuntime';
import skateboardWorld from '../../worlds/skateboard-incline/skateboard.world.json';
import { assertLiveModelWasUsed, runLiveAiCheck, startLiveAiBackend } from './liveAiHarness';

let stopBackend: (() => Promise<void>) | undefined;

beforeAll(async () => {
  stopBackend = await startLiveAiBackend();
});

afterAll(async () => {
  await stopBackend?.();
});

describe('Live Gemini semantic integration trace', () => {
  it('completes Prompt → Intent → Compile → Execute → Observe → Modify → Undo → Redo', () => runLiveAiCheck('Fourier integration trace', async () => {
    const initialLoad = await replaceWorld(skateboardWorld);
    expect(initialLoad.success).toBe(true);

    const response = await GeminiService.processUserPrompt(
      [{ role: 'user', content: 'Make Fourier transforms intuitive using sound.' }],
      initialLoad.runtime!.document,
      'gemini-3.6-flash'
    );
    assertLiveModelWasUsed(response);
    expect([
      response.worldIntent?.representation.primaryMode,
      ...(response.worldIntent?.representation.supportingModes ?? [])
    ]).toContain('sound');
    expect(response.intelligenceTrace?.stages.map(stage => stage.operation)).toEqual(
      expect.arrayContaining(['designLearningWorld', 'compileLearningWorld'])
    );

    const loadResult = await replaceWorld(response.newWorldDocument!);
    expect(loadResult.success, loadResult.errors?.join(' · ')).toBe(true);
    const runtime = loadResult.runtime!;
    expect(runtime.validateProjectionParity().valid).toBe(true);

    const entity = Object.values(runtime.document.entities).find(candidate =>
      candidate.capabilities.some(capability => capability.type === 'simulation.causalModel' && capability.parameters.length > 0)
    );
    expect(entity, 'Fourier world must expose a typed causal parameter').toBeDefined();
    const model = entity!.capabilities.find(capability => capability.type === 'simulation.causalModel');
    if (model?.type !== 'simulation.causalModel') throw new Error('Causal model missing');
    const parameter = model.parameters[0];
    const priorValue = parameter.value;
    const changedValue = Math.min(parameter.maximum, Math.max(parameter.minimum, priorValue + parameter.step));
    expect(changedValue).not.toBe(priorValue);

    for (let tick = 0; tick < 60; tick++) runtime.step(1 / 60);
    expect(runtime.causalModels.getHistory(entity!.id, model.id).length).toBeGreaterThan(2);

    const capabilities = structuredClone(entity!.capabilities);
    const changedModel = capabilities.find(capability => capability.type === 'simulation.causalModel');
    if (changedModel?.type !== 'simulation.causalModel') throw new Error('Causal model missing');
    changedModel.parameters[0].value = changedValue;
    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: entity!.id,
      patch: { capabilities }
    });
    expect(runtime.causalModels.getValues(entity!.id, model.id)[parameter.id]).toBe(changedValue);

    runtime.commands.undo();
    expect(runtime.causalModels.getValues(entity!.id, model.id)[parameter.id]).toBe(priorValue);
    runtime.commands.redo();
    expect(runtime.causalModels.getValues(entity!.id, model.id)[parameter.id]).toBe(changedValue);

    runtime.resetVisualizationHistory();
    expect(runtime.causalModels.getHistory(entity!.id, model.id)).toHaveLength(1);
    runtime.physics?.dispose();
    initialLoad.runtime?.physics?.dispose();
  }, 120_000));
});
