import { describe, expect, it } from 'vitest';
import { LearningWorldIntentSchema } from './intelligenceSchemas';

function intentWithRepresentation(primaryMode: 'spatial-3d' | 'graph', threeDimensionalityIsNecessary: boolean) {
  return {
    learningGoal: 'Understand a causal relationship',
    phenomenon: {
      description: 'A cause changes an observable effect.',
      governingIdeas: ['Cause precedes effect'],
      prerequisites: []
    },
    learnerModel: {
      likelyMisconceptions: ['The effect changes independently'],
      assumedKnowledge: [],
      uncertainty: []
    },
    experientialThesis: 'Changing the cause makes the effect visibly change.',
    representation: {
      primaryMode,
      supportingModes: ['graph' as const],
      rationale: 'The evidence is directly visible.',
      threeDimensionalityIsNecessary
    },
    causalStructure: [{
      variable: 'cause',
      affects: ['effect'],
      relationship: 'Increasing cause increases effect.',
      observableEffect: 'The plotted effect rises.'
    }],
    manipulables: [{ concept: 'cause', action: 'Change the cause', expectedLearningValue: 'Test causality' }],
    observables: [{ concept: 'effect', visualEncoding: 'A plotted value', importance: 'primary' as const }],
    sceneStrategy: { environment: 'A graph workspace', entities: [], spatialRelationships: [] },
    discoverySequence: [{ stage: 'test', learnerAction: 'Change the cause', intendedInsight: 'Cause changes effect' }],
    misconceptionTests: [{ misconception: 'No relationship', experiment: 'Change cause', expectedDisconfirmation: 'Effect changes' }],
    counterfactuals: [{ change: 'Hold cause fixed', reason: 'Control comparison', intendedInsight: 'Effect stays fixed' }],
    masteryEvidence: [{ behavior: 'Predicts effect changes', indicatesUnderstandingOf: 'the causal relationship' }],
    requestedCapabilities: ['causal relationship visualization']
  };
}

describe('LearningWorldIntentSchema representation invariants', () => {
  it('rejects spatial 3D as primary when the intent says 3D is unnecessary', () => {
    const result = LearningWorldIntentSchema.safeParse(intentWithRepresentation('spatial-3d', false));

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['representation', 'primaryMode']);
    }
  });

  it('accepts an honest non-spatial primary representation', () => {
    expect(LearningWorldIntentSchema.safeParse(intentWithRepresentation('graph', false)).success).toBe(true);
  });
});
