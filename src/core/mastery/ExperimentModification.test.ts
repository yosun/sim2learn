import { describe, expect, it, vi } from 'vitest';
import { CanonicalWorldDocumentSchema } from '../document/schema';
import { WorldRuntime } from '../runtime/WorldRuntime';
import projectileFixture from '../../worlds/projectile-speed-comparison/projectile-speed-comparison.world.json';
import {
  ActiveExperimentContext,
  ExperimentModificationIntent
} from './modificationSchema';
import {
  ExperimentIntentClassifier,
  ExperimentModifier
} from './ExperimentModification';
import {
  createMasterySession,
  markExperimentGenerated,
  recordClarificationRequested,
  recordExplorationFollowUp,
  requestExplanation,
  submitDiagnosticAnswer
} from './firstLoop';
import { ExplanatoryExperimentSchema, ExplanatoryGenerationContext } from './schema';

const fixtureDoc = CanonicalWorldDocumentSchema.parse(projectileFixture);

function createTestContext(): {
  context: ExplanatoryGenerationContext;
  activeContext: ActiveExperimentContext;
  runtime: WorldRuntime;
} {
  let session = createMasterySession('attempt-mod-test', '2026-08-12T10:00:00.000Z');
  session = submitDiagnosticAnswer(session, 'ball-b', '2026-08-12T10:00:01.000Z');
  session = requestExplanation(session, {
    selectedHypothesisId: 'projectile-motion.horizontal-speed-changes-fall-time',
    confusionText: 'I thought faster balls reached the ground first.'
  }, '2026-08-12T10:00:02.000Z');

  const activeContext: ActiveExperimentContext = {
    variants: [
      { id: 'variant-1', name: 'Slow Ball', entityId: 'slow-ball', color: '#38bdf8' },
      { id: 'variant-2', name: 'Fast Ball', entityId: 'fast-ball', color: '#fb7185' }
    ],
    activeIndependentVariable: 'horizontal_velocity',
    controlledVariables: ['release_height', 'gravity', 'air_resistance'],
    presentationState: { layout: 'default' },
    recentLearnerActions: ['run'],
    explanatoryGoal: 'Compare vertical fall under different horizontal speeds.',
    strategy: 'controlled_comparison'
  };

  const runtime = new WorldRuntime(structuredClone(fixtureDoc));
  return { context: session.explanationContext!, activeContext, runtime };
}

describe('Structured Experiment Modification Language', () => {
  describe('Semantic Generalization across Synonymous Phrasings', () => {
    it('generalizes presentation layout changes without phrase hardcoding', async () => {
      const { context, activeContext } = createTestContext();

      const phrasing1 = await ExperimentIntentClassifier.classify(
        'Can you compare the two side by side?',
        context,
        activeContext
      );
      const phrasing2 = await ExperimentIntentClassifier.classify(
        'Could you separate these so I can watch both at once?',
        context,
        activeContext
      );

      expect(phrasing1.intent).toMatchObject({
        type: 'presentation_change',
        layout: 'side_by_side'
      });
      expect(phrasing2.intent).toMatchObject({
        type: 'presentation_change',
        layout: 'side_by_side'
      });
      expect(phrasing1.confidence).toBeGreaterThan(0.85);
      expect(phrasing2.confidence).toBeGreaterThan(0.85);
    });

    it('generalizes parameter mutations without phrase hardcoding', async () => {
      const { context, activeContext } = createTestContext();

      const phrasing1 = await ExperimentIntentClassifier.classify(
        'What if gravity were stronger?',
        context,
        activeContext
      );
      const phrasing2 = await ExperimentIntentClassifier.classify(
        'Turn gravity way up and let’s see what happens.',
        context,
        activeContext
      );

      expect(phrasing1.intent).toMatchObject({
        type: 'parameter_change',
        target: 'gravity',
        operation: 'increase'
      });
      expect(phrasing2.intent).toMatchObject({
        type: 'parameter_change',
        target: 'gravity',
        operation: 'increase',
        magnitude: 'extreme'
      });
    });

    it('generalizes contrast amplification without phrase hardcoding', async () => {
      const { context, activeContext } = createTestContext();

      const phrasing1 = await ExperimentIntentClassifier.classify(
        'Make the difference more obvious.',
        context,
        activeContext
      );
      const phrasing2 = await ExperimentIntentClassifier.classify(
        'Spread the launch velocities apart so it’s clearer.',
        context,
        activeContext
      );

      expect(phrasing1.intent).toMatchObject({
        type: 'contrast_change'
      });
      expect(phrasing2.intent).toMatchObject({
        type: 'contrast_change'
      });
    });

    it('generalizes explanatory inquiries into scientific claims', async () => {
      const { context, activeContext } = createTestContext();

      const phrasing1 = await ExperimentIntentClassifier.classify(
        'Why does mass not matter?',
        context,
        activeContext
      );
      const phrasing2 = await ExperimentIntentClassifier.classify(
        'Does changing the weight change how fast they drop?',
        context,
        activeContext
      );

      expect(phrasing1.intent).toMatchObject({
        type: 'explanatory_question'
      });
      expect(phrasing2.intent).toMatchObject({
        type: 'explanatory_question'
      });
    });
  });

  describe('Contextual Ambiguity Handling ("Can you make them farther apart?")', () => {
    it('detects ambiguity and returns needsClarification without assigning a fixed intent', async () => {
      const { context, activeContext } = createTestContext();

      const result = await ExperimentIntentClassifier.classify(
        'Can you make them farther apart?',
        context,
        activeContext
      );

      expect(result.intent).toBeUndefined();
      expect(result.needsClarification).toBeDefined();
      expect(result.needsClarification?.question).toContain('Do you mean move the two experiments farther apart visually');
      expect(result.needsClarification?.options).toHaveLength(2);
      expect(result.needsClarification?.options.map(o => o.intent.type)).toEqual([
        'presentation_change',
        'contrast_change'
      ]);
    });

    it('preserves provenance for the ambiguity decision and resolved clarification', async () => {
      const { context, activeContext, runtime } = createTestContext();
      let session = createMasterySession('attempt-ambiguity-prov', '2026-08-12T10:00:00.000Z');
      session = submitDiagnosticAnswer(session, 'ball-b', '2026-08-12T10:00:01.000Z');
      session = requestExplanation(session, { confusionText: 'Confused' }, '2026-08-12T10:00:02.000Z');
      session = markExperimentGenerated(session, ExplanatoryExperimentSchema.parse({
        id: 'exp-1',
        worldDocumentId: runtime.document.id,
        strategy: 'controlled_comparison',
        explanatoryGoal: 'Test',
        controlledVariables: ['height'],
        independentVariable: 'velocity',
        dependentVariable: 'position',
        interactionPrompt: 'Run',
        expectedEvidence: 'Evidence'
      }), '2026-08-12T10:00:03.000Z');

      const ambiguousPrompt = 'Can you make them farther apart?';
      const classification = await ExperimentIntentClassifier.classify(
        ambiguousPrompt,
        context,
        activeContext
      );

      // Record ambiguity event in session
      session = recordClarificationRequested(
        session,
        ambiguousPrompt,
        classification.needsClarification!,
        '2026-08-12T10:00:04.000Z'
      );
      expect(session.events.at(-1)?.type).toBe('mastery.exploration.clarification.requested');

      // Learner selects the visual presentation option
      const selectedOption = classification.needsClarification!.options[0];
      const mod = await ExperimentModifier.apply(
        selectedOption.intent,
        context,
        activeContext,
        runtime
      );

      session = recordExplorationFollowUp(session, {
        prompt: ambiguousPrompt,
        outcome: 'presentation-updated',
        worldDocumentId: runtime.document.id,
        responseText: mod.responseText,
        intent: selectedOption.intent,
        provenance: {
          learnerUtterance: ambiguousPrompt,
          classifiedIntent: selectedOption.intent,
          clarificationRequest: classification.needsClarification,
          clarificationResolution: selectedOption.label,
          deterministicOperation: mod.operation,
          affectedState: mod.affectedState,
          resultingEvidenceSummary: mod.responseText
        }
      }, undefined, '2026-08-12T10:00:05.000Z');

      const lastEvent = session.events.at(-1)!;
      expect(lastEvent.type).toBe('mastery.exploration.followup.applied');
      expect((lastEvent.data as any).provenance).toMatchObject({
        learnerUtterance: ambiguousPrompt,
        clarificationResolution: selectedOption.label,
        deterministicOperation: 'presentation.reposition'
      });
    });
  });

  describe('Deterministic Realization Engine', () => {
    it('applies presentation changes without mutating authoritative physics coordinates', async () => {
      const { context, activeContext, runtime } = createTestContext();

      const initialSlowPos = structuredClone(runtime.document.entities['slow-ball']?.transform?.position);
      const initialFastPos = structuredClone(runtime.document.entities['fast-ball']?.transform?.position);

      const intent: ExperimentModificationIntent = {
        type: 'presentation_change',
        layout: 'side_by_side',
        visualSeparationMeters: 4.0
      };

      const result = await ExperimentModifier.apply(intent, context, activeContext, runtime);

      expect(result.success).toBe(true);
      expect(result.operation).toBe('presentation.reposition');

      // Authoritative physics initial positions MUST remain untouched
      expect(runtime.document.entities['slow-ball']?.transform?.position).toEqual(initialSlowPos);
      expect(runtime.document.entities['fast-ball']?.transform?.position).toEqual(initialFastPos);

      // Presentation layout metadata is set for visual rendering
      const presentationLayout = runtime.document.metadata?.presentationLayout as any;
      expect(presentationLayout?.offsets).toBeDefined();
      expect(presentationLayout?.offsets?.['slow-ball']).toEqual([0, 0, -2]);
      expect(presentationLayout?.offsets?.['fast-ball']).toEqual([0, 0, 2]);
    });

    it('mutates parameters via atomic command without world regeneration', async () => {
      const { context, activeContext, runtime } = createTestContext();

      const intent: ExperimentModificationIntent = {
        type: 'parameter_change',
        target: 'gravity',
        operation: 'increase',
        magnitude: 'moderate'
      };

      const result = await ExperimentModifier.apply(intent, context, activeContext, runtime);

      expect(result.success).toBe(true);
      expect(result.operation).toBe('parameter.mutate');
      expect(runtime.document.regimeConfig?.gravity[1]).toBe(-19.62);
    });

    it('amplifies contrast while strictly preserving controlled variables', async () => {
      const { context, activeContext, runtime } = createTestContext();

      const initialGravity = runtime.document.regimeConfig?.gravity;
      const initialHeightSlow = runtime.document.entities['slow-ball']?.transform?.position?.[1];
      const initialHeightFast = runtime.document.entities['fast-ball']?.transform?.position?.[1];

      const intent: ExperimentModificationIntent = {
        type: 'contrast_change',
        magnitude: 'strong'
      };

      const result = await ExperimentModifier.apply(intent, context, activeContext, runtime);

      expect(result.success).toBe(true);
      expect(result.operation).toBe('contrast.amplify');

      // Independent velocities are amplified
      const rbSlow = runtime.document.entities['slow-ball']?.capabilities.find(c => c.type === 'physics.rigidBody') as any;
      const rbFast = runtime.document.entities['fast-ball']?.capabilities.find(c => c.type === 'physics.rigidBody') as any;
      const velSlow = rbSlow.initialVelocity || rbSlow.linearVelocity;
      const velFast = rbFast.initialVelocity || rbFast.linearVelocity;
      expect(velSlow[0]).toBeLessThan(velFast[0]);

      // Controlled variables MUST be preserved
      expect(runtime.document.regimeConfig?.gravity).toEqual(initialGravity);
      expect(runtime.document.entities['slow-ball']?.transform?.position?.[1]).toBe(initialHeightSlow);
      expect(runtime.document.entities['fast-ball']?.transform?.position?.[1]).toBe(initialHeightFast);
    });

    it('routes explanatory questions through ExplanatoryNeed and ExperimentDesigner', async () => {
      const { context, activeContext, runtime } = createTestContext();

      const mockGenerateWorld = vi.fn(async (_prompt: string) => ({
        success: true,
        document: fixtureDoc,
        userFacingSummary: 'Generated mass investigation.'
      }));

      const intent: ExperimentModificationIntent = {
        type: 'explanatory_question',
        claimOrQuestion: 'Why does mass not matter?'
      };

      const result = await ExperimentModifier.apply(intent, context, activeContext, runtime, mockGenerateWorld);

      expect(result.success).toBe(true);
      expect(result.operation).toBe('experiment.redesign');
      expect(mockGenerateWorld).toHaveBeenCalledOnce();
      const prompt = mockGenerateWorld.mock.calls[0][0];
      expect(prompt).toContain('Why does mass not matter?');
      expect(prompt).toContain('controlled_comparison');
      expect(result.replacementExperiment?.strategy).toBe('controlled_comparison');
      expect(result.replacementDocument?.metadata?.masteryProvenance).toMatchObject({
        inquiry: 'Why does mass not matter?',
        inferredStrategy: 'controlled_comparison'
      });
    });

    it('fails explicitly when target parameter cannot be resolved to any entity capability', async () => {
      const { context, activeContext, runtime } = createTestContext();

      const intent: ExperimentModificationIntent = {
        type: 'parameter_change',
        target: 'quantum_spin_orbital_polarization',
        operation: 'set',
        value: 42
      };

      await expect(ExperimentModifier.apply(intent, context, activeContext, runtime)).rejects.toThrow(
        /does not match any capability or parameter metadata/
      );

      // Verify rigid body velocity was NOT modified as a silent fallback
      const rb = runtime.document.entities['slow-ball']?.capabilities.find(c => c.type === 'physics.rigidBody') as any;
      expect(rb.linearVelocity).toEqual([4, 0, 0]);
    });

    it('amplifies contrast for mass when the active independent variable is mass', async () => {
      const { context, runtime } = createTestContext();
      const massActiveContext: ActiveExperimentContext = {
        variants: [
          { id: 'variant-1', name: 'Light Bob', entityId: 'slow-ball', color: '#38bdf8' },
          { id: 'variant-2', name: 'Heavy Bob', entityId: 'fast-ball', color: '#fb7185' }
        ],
        activeIndependentVariable: 'mass',
        controlledVariables: ['length', 'gravity', 'initial_angle'],
        presentationState: { layout: 'default' },
        recentLearnerActions: ['run'],
        explanatoryGoal: 'Compare pendulum oscillation period across different bob masses.',
        strategy: 'controlled_comparison'
      };

      const intent: ExperimentModificationIntent = {
        type: 'contrast_change',
        magnitude: 'strong'
      };

      const result = await ExperimentModifier.apply(intent, context, massActiveContext, runtime);
      expect(result.success).toBe(true);
      expect(result.operation).toBe('contrast.amplify');

      const rb1 = runtime.document.entities['slow-ball']?.capabilities.find(c => c.type === 'physics.rigidBody') as any;
      const rb2 = runtime.document.entities['fast-ball']?.capabilities.find(c => c.type === 'physics.rigidBody') as any;

      expect(rb1.massKg).toBeLessThan(rb2.massKg);
      expect(result.affectedState.parameters).toHaveProperty('slow-ball.massKg');
      expect(result.affectedState.parameters).toHaveProperty('fast-ball.massKg');
    });
  });
});

