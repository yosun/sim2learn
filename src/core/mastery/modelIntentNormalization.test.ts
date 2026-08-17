import { afterEach, describe, expect, it, vi } from 'vitest';
import projectileFixture from '../../worlds/projectile-speed-comparison/projectile-speed-comparison.world.json';
import { CanonicalWorldDocumentSchema } from '../document/schema';
import { logger } from '../logging/Logger';
import { WorldRuntime } from '../runtime/WorldRuntime';
import { ExperimentIntentClassifier, ExperimentModifier } from './ExperimentModification';
import { createMasterySession, requestExplanation, submitDiagnosticAnswer } from './firstLoop';
import { normalizeModelModificationIntent } from './modelIntentNormalization';
import { ActiveExperimentContextSchema } from './modificationSchema';

const activeContext = ActiveExperimentContextSchema.parse({
  variants: [
    { id: 'variant-1', name: 'Slow Ball', entityId: 'slow-ball' },
    { id: 'variant-2', name: 'Fast Ball', entityId: 'fast-ball' }
  ],
  activeIndependentVariable: 'horizontal_velocity',
  controlledVariables: ['release_height', 'gravity', 'air_resistance'],
  presentationState: { layout: 'default' },
  recentLearnerActions: ['run'],
  explanatoryGoal: 'Compare vertical fall under different horizontal speeds.',
  strategy: 'controlled_comparison'
});

const normalizationContext = {
  learnerPrompt: 'A natural learner request.',
  activeContext,
  model: 'gemini-3.7-flash'
};

function explanatoryContext() {
  let session = createMasterySession('normalization-contract', '2026-08-16T10:00:00.000Z');
  session = submitDiagnosticAnswer(session, 'ball-b', '2026-08-16T10:00:01.000Z');
  session = requestExplanation(session, {}, '2026-08-16T10:00:02.000Z');
  return session.explanationContext!;
}

function geminiResponse(payload: unknown): Response {
  return new Response(JSON.stringify({
    requestId: 'gateway-test-request',
    data: payload,
    trace: {
      operation: 'classifyExperimentIntent',
      role: 'experiment-intent-classifier',
      requestType: 'structured-text',
      requestId: 'gateway-test-request',
      model: 'gemini-3.7-flash',
      startedAt: '2026-08-17T00:00:00.000Z',
      latencyMs: 1,
      attempt: 1,
      status: 'success',
      responseReceived: true,
      imageInput: { present: false },
      inputSummary: 'test'
    }
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  logger.clearBuffer();
});

describe('Gemini model intent normalization contract', () => {
  it('preserves an exact environmental scale factor', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.96,
      reasoning: 'Scale the environmental gravitational acceleration by three.',
      intent: {
        type: 'parameter_change',
        target: 'environment.gravity',
        operation: 'multiply',
        value: 3,
        description: 'Increase gravitational acceleration by a factor of 3.'
      }
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification).toMatchObject({
      confidence: 0.96,
      reasoning: 'Scale the environmental gravitational acceleration by three.',
      intent: {
        type: 'parameter_change',
        target: 'gravity',
        operation: 'scale',
        scaleFactor: 3,
        description: 'Increase gravitational acceleration by a factor of 3.'
      },
      provenance: {
        source: 'llm',
        disposition: 'normalized',
        modelConfidence: 0.96
      }
    });
  });

  it('recovers an exact multiplier expressed in model reasoning when the operation is omitted', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.94,
      reasoning: 'The requested environmental force should become four times its current strength.',
      intent: {
        type: 'parameter_change',
        parameter: 'gravity'
      }
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification.intent).toMatchObject({
      type: 'parameter_change',
      target: 'gravity',
      operation: 'scale',
      scaleFactor: 4
    });
  });

  it('recovers a canonical physical target expressed only in model reasoning', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.97,
      reasoning: 'Modify environmental gravitational acceleration by a factor of five.',
      intent: {
        type: 'parameter_change'
      }
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification.intent).toMatchObject({
      type: 'parameter_change',
      target: 'gravity',
      operation: 'scale',
      scaleFactor: 5
    });
  });

  it('resolves a model variant target to the canonical entity id', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.95,
      reasoning: 'Change the mass of the first experiment variant only.',
      intent: {
        type: 'parameter_change',
        target: 'variant-1',
        parameter: 'mass',
        value_description: 'higher mass and density'
      },
      needsClarification: null
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification.intent).toMatchObject({
      type: 'parameter_change',
      target: 'mass',
      operation: 'increase',
      targetEntityId: 'slow-ball',
      description: 'higher mass and density'
    });
  });

  it('flattens nested model presentation structures without changing physics', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.98,
      reasoning: 'Give each comparison its own visual lane.',
      intent: {
        type: 'presentation_change',
        presentation: {
          layout: 'split_lanes',
          targetVariants: ['variant-1', 'variant-2']
        }
      },
      needsClarification: null
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification.intent).toMatchObject({
      type: 'presentation_change',
      layout: 'side_by_side',
      targetEntityIds: ['slow-ball', 'fast-ball']
    });
  });

  it('preserves explanatory focus and related variables under claimOrQuestion', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.98,
      reasoning: 'This is a conceptual physics question.',
      intent: {
        type: 'explanatory_question',
        question: 'How can both objects land together despite different path lengths?',
        focusConcept: 'independence_of_motion',
        relatedVariables: ['horizontal_velocity', 'path_length', 'fall_time']
      }
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification.intent).toEqual({
      type: 'explanatory_question',
      claimOrQuestion: 'How can both objects land together despite different path lengths?',
      focusConcept: 'independence_of_motion',
      relatedVariables: ['horizontal_velocity', 'path_length', 'fall_time']
    });
  });

  it('normalizes an ambiguous model response and every clarification option', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.95,
      reasoning: 'Separation could mean physical coordinates or visual lanes.',
      intent: null,
      needsClarification: {
        question: 'Change physical positions or only the visual layout?',
        ambiguityReason: 'Two distinct state owners could satisfy the request.',
        options: [
          {
            id: 'physical',
            label: 'Move the physical starting positions farther apart',
            intent: {
              type: 'parameter_change'
            }
          },
          {
            id: 'visual',
            label: 'Use separate visual lanes',
            intent: {
              type: 'presentation_change',
              targetLayout: 'split_lanes'
            }
          }
        ]
      }
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification.intent).toBeUndefined();
    expect(result.classification.needsClarification).toMatchObject({
      question: 'Change physical positions or only the visual layout?',
      ambiguityReason: 'Two distinct state owners could satisfy the request.',
      options: [
        { intent: { type: 'parameter_change', target: 'initial_position', operation: 'increase' } },
        { intent: { type: 'presentation_change', layout: 'side_by_side' } }
      ]
    });
  });

  it('canonicalizes a Zod-valid parameter alias inside a clarification option', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.9,
      reasoning: 'There are two plausible owners for the requested spacing.',
      needsClarification: {
        question: 'Visual spacing or physical spacing?',
        ambiguityReason: 'The state owner is ambiguous.',
        options: [{
          id: 'physical',
          label: 'Change physical spacing',
          intent: {
            type: 'parameter_change',
            target: 'initial_position_offset',
            operation: 'increase'
          }
        }]
      }
    }, normalizationContext);

    expect(result.status).toBe('normalized');
    if (result.status !== 'normalized') return;
    expect(result.classification.needsClarification?.options[0].intent).toMatchObject({
      type: 'parameter_change',
      target: 'initial_position',
      operation: 'increase'
    });
  });

  it('reports normalization reasons when no canonical intent can be produced', () => {
    const result = normalizeModelModificationIntent({
      confidence: 0.7,
      reasoning: 'The requested change is underspecified.',
      intent: { type: 'parameter_change', target: 'gravity' }
    }, normalizationContext);

    expect(result.status).toBe('invalid');
    if (result.status !== 'invalid') return;
    expect(result.invalidReasons.join(' ')).toContain('operation');
    expect(result.modelConfidence).toBe(0.7);
    expect(result.modelReasoning).toBe('The requested change is underspecified.');
  });
});

describe('Gemini classifier telemetry', () => {
  it('emits llm.accepted for an already canonical result', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => geminiResponse({
      confidence: 0.93,
      reasoning: 'The learner directly selected gravity.',
      intent: { type: 'parameter_change', target: 'gravity', operation: 'increase' }
    })));
    logger.clearBuffer();

    const result = await ExperimentIntentClassifier.classify(
      'A generic parameter request.',
      explanatoryContext(),
      activeContext,
      'server'
    );

    expect(result.provenance?.disposition).toBe('accepted');
    expect(logger.getEventsByChannel('ai').map(event => event.event)).toEqual(['llm.accepted']);
  });

  it('emits llm.normalized when alternate model fields become canonical', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => geminiResponse({
      confidence: 0.91,
      reasoning: 'The visual layout should use split lanes.',
      intent: { type: 'presentation_change', presentation: { layout: 'split_lanes' } },
      needsClarification: null
    })));
    logger.clearBuffer();

    const result = await ExperimentIntentClassifier.classify(
      'A generic layout request.',
      explanatoryContext(),
      activeContext,
      'server'
    );

    expect(result.provenance?.disposition).toBe('normalized');
    expect(logger.getEventsByChannel('ai').map(event => event.event)).toEqual(['llm.normalized']);
  });

  it('records llm.invalid before fallback.used and preserves the model failure provenance', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => geminiResponse({
      confidence: 0.72,
      reasoning: 'A parameter was selected but no operation was supplied.',
      intent: { type: 'parameter_change', target: 'gravity' }
    })));
    logger.clearBuffer();

    const result = await ExperimentIntentClassifier.classify(
      'A generic open inquiry.',
      explanatoryContext(),
      activeContext,
      'server'
    );

    expect(result.provenance).toMatchObject({
      source: 'fallback',
      disposition: 'invalid',
      modelConfidence: 0.72,
      modelReasoning: 'A parameter was selected but no operation was supplied.'
    });
    expect(result.provenance?.invalidReasons.join(' ')).toContain('operation');
    expect(logger.getEventsByChannel('ai').map(event => event.event)).toEqual([
      'llm.invalid',
      'fallback.used'
    ]);
  });
});

describe('Normalized intent realization', () => {
  it('applies an exact gravity multiplier', async () => {
    const runtime = new WorldRuntime(CanonicalWorldDocumentSchema.parse(structuredClone(projectileFixture)));
    const result = await ExperimentModifier.apply({
      type: 'parameter_change',
      target: 'gravity',
      operation: 'scale',
      scaleFactor: 3,
      magnitude: 'moderate'
    }, explanatoryContext(), activeContext, runtime);

    expect(result.operation).toBe('parameter.mutate');
    expect(runtime.document.regimeConfig?.type).toBe('macroscopic.mechanics');
    if (runtime.document.regimeConfig?.type === 'macroscopic.mechanics') {
      expect(runtime.document.regimeConfig.gravity).toEqual([0, -29.43, 0]);
    }
  });

  it('applies a mass change only to the resolved target entity', async () => {
    const runtime = new WorldRuntime(CanonicalWorldDocumentSchema.parse(structuredClone(projectileFixture)));
    const result = await ExperimentModifier.apply({
      type: 'parameter_change',
      target: 'mass',
      targetEntityId: 'slow-ball',
      operation: 'increase',
      magnitude: 'moderate'
    }, explanatoryContext(), activeContext, runtime);

    const slowBody = runtime.document.entities['slow-ball'].capabilities.find(capability => capability.type === 'physics.rigidBody');
    const fastBody = runtime.document.entities['fast-ball'].capabilities.find(capability => capability.type === 'physics.rigidBody');
    expect(result.operation).toBe('parameter.mutate');
    expect(slowBody?.type === 'physics.rigidBody' ? slowBody.massKg : undefined).toBe(1.5);
    expect(fastBody?.type === 'physics.rigidBody' ? fastBody.massKg : undefined).toBe(1);
  });
});
