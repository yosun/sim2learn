import { describe, expect, it, vi } from 'vitest';
import { CanonicalWorldDocumentSchema } from '../document/schema';
import { CapabilityResolver } from '../ai/CapabilityResolver';
import { WorldPlanner } from '../ai/WorldPlanner';
import projectileFixture from '../../worlds/projectile-speed-comparison/projectile-speed-comparison.world.json';
import {
  buildExplanatoryWorldPrompt,
  generateExplanatoryWorld,
  requestExplorationFollowUp
} from './explanatoryGeneration';
import {
  createMasterySession,
  requestExplanation,
  submitDiagnosticAnswer
} from './firstLoop';

const fixtureWorld = CanonicalWorldDocumentSchema.parse(projectileFixture);

function explanationContext() {
  let session = createMasterySession('attempt-generation-contract', '2026-08-12T10:00:00.000Z');
  session = submitDiagnosticAnswer(session, 'ball-b', '2026-08-12T10:00:01.000Z');
  session = requestExplanation(session, {
    selectedHypothesisId: 'projectile-motion.horizontal-speed-changes-fall-time',
    confusionText: 'If it is moving faster overall, why would it not land sooner?'
  }, '2026-08-12T10:00:02.000Z');
  return session.explanationContext!;
}

describe('learner-directed explanatory generation', () => {
  it('sends the complete learner and curriculum context through the normal world-generation contract', async () => {
    const context = explanationContext();
    const fixturePlan = WorldPlanner.parseCompositionalIntent(buildExplanatoryWorldPrompt(context));
    const generateWorld = vi.fn(async () => ({
      success: true,
      document: fixtureWorld,
      plan: fixturePlan,
      userFacingSummary: 'Built a learner-directed comparison.'
    }));

    const generated = await generateExplanatoryWorld(context, generateWorld);

    expect(generateWorld).toHaveBeenCalledOnce();
    const submittedPrompt = generateWorld.mock.calls[0][0];
    expect(submittedPrompt).toContain(context.learningObjective);
    expect(submittedPrompt).toContain(context.originalQuestion.stem);
    expect(submittedPrompt).toContain(context.learnerAnswer.label);
    expect(submittedPrompt).toContain(context.learnerRequest.confusionText);
    for (const hypothesis of context.misconceptionHypotheses) {
      expect(submittedPrompt).toContain(hypothesis.id);
    }
    expect(generated.experiment).toMatchObject({
      worldDocumentId: fixtureWorld.id,
      strategy: 'controlled_comparison',
      independentVariable: 'horizontal_velocity',
      dependentVariable: 'motion_response'
    });
    expect(generated.document.metadata?.masteryProvenance).toMatchObject({
      attemptId: context.attemptId,
      generationContext: context
    });
  });

  it('does not place the controlled transfer item in the explanatory generation prompt', () => {
    const prompt = buildExplanatoryWorldPrompt(explanationContext());
    expect(prompt).not.toContain('airplane moving horizontally');
    expect(prompt).toContain('Do not include or reveal the transfer assessment question.');
  });

  it('builds a relevant two-body comparison through the deterministic semantic fallback', () => {
    const plan = WorldPlanner.parseCompositionalIntent(buildExplanatoryWorldPrompt(explanationContext()));
    const dynamicEntities = plan.entities.filter(entity => !entity.isStatic);

    expect(plan.semanticDecomposition?.requestedComparisons[0]).toMatchObject({
      variable: 'horizontal_velocity',
      controlledVariables: expect.arrayContaining(['release_height', 'gravity'])
    });
    expect(dynamicEntities).toHaveLength(2);
    expect(dynamicEntities.map(entity => entity.initialVelocity)).toEqual([[4, 0, 0], [8, 0, 0]]);
    expect(plan.experimentDesign).toMatchObject({
      strategy: 'controlled_comparison',
      independentVariables: ['horizontal_velocity']
    });

    const resolved = CapabilityResolver.resolvePlan(plan);
    expect(resolved.resolvedEntities.filter(entity => !entity.isStatic).map(entity => entity.runtimeId))
      .toEqual(['object-1', 'object-2']);
  });

  it('passes open-ended follow-ups through the same executable command contract', async () => {
    const context = explanationContext();
    const generated = await generateExplanatoryWorld(context, async () => ({
      success: true,
      document: fixtureWorld,
      userFacingSummary: 'Built a comparison.'
    }));
    const processPrompt = vi.fn(async () => ({
      text: 'Gravity is now stronger.',
      command: {
        type: 'parameter.set' as const,
        observableId: 'world.gravity.y',
        value: -19.62
      }
    }));

    const result = await requestExplorationFollowUp(
      context,
      generated.experiment,
      fixtureWorld,
      'What if gravity were stronger?',
      processPrompt
    );

    expect(processPrompt).toHaveBeenCalledOnce();
    expect(result.prompt).toContain('What if gravity were stronger?');
    expect(result.prompt).toContain(context.learningObjective);
    expect(result.response.command).toMatchObject({ type: 'parameter.set', value: -19.62 });
  });

  it('lets learner wording change the deterministic generated physics conditions', () => {
    const context = explanationContext();
    const strongerGravityContext = {
      ...context,
      learnerRequest: {
        ...context.learnerRequest,
        confusionText: `${context.learnerRequest.confusionText}\nFollow-up: What if gravity were stronger?`
      }
    };

    const plan = WorldPlanner.parseCompositionalIntent(buildExplanatoryWorldPrompt(strongerGravityContext));
    expect(plan.gravityVector).toEqual([0, -20, 0]);
    expect(plan.entities.filter(entity => !entity.isStatic)).toHaveLength(2);
  });
});
