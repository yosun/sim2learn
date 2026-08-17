import { describe, expect, it } from 'vitest';
import { WorldDocumentAuthoringSchema } from '../core/document/schema';
import { composeSemanticExperience } from './semanticComposition';

const intent = {
  learningGoal: 'Explain how driving frequency changes a resonant response.',
  phenomenon: {
    description: 'A driven system responds differently across frequencies.',
    governingIdeas: ['Resonance'],
    prerequisites: []
  },
  learnerModel: {
    likelyMisconceptions: ['Larger frequency always means a larger response.'],
    assumedKnowledge: [],
    uncertainty: []
  },
  experientialThesis: 'The peak is easier to understand when the learner produces it.',
  representation: {
    primaryMode: 'graph' as const,
    supportingModes: [],
    rationale: 'A graph makes the response peak legible.',
    threeDimensionalityIsNecessary: false
  },
  causalStructure: [{
    variable: 'driving frequency',
    affects: ['response amplitude'],
    relationship: 'produces a peaked response in',
    observableEffect: 'The amplitude graph rises and falls.'
  }],
  manipulables: [{
    concept: 'driving frequency',
    action: 'Sweep the driving frequency',
    expectedLearningValue: 'Find the resonance peak.'
  }],
  observables: [
    { concept: 'response amplitude', visualEncoding: 'A large live amplitude trace', importance: 'primary' as const },
    { concept: 'phase', visualEncoding: 'A smaller phase trace', importance: 'secondary' as const }
  ],
  sceneStrategy: { environment: 'graph', entities: ['system'], spatialRelationships: [] },
  discoverySequence: [{ stage: 'sweep', learnerAction: 'change frequency', intendedInsight: 'A peak appears.' }],
  misconceptionTests: [{ misconception: 'monotonic response', experiment: 'sweep past resonance', expectedDisconfirmation: 'The response falls again.' }],
  counterfactuals: [{ change: 'increase damping', reason: 'compare peaks', intendedInsight: 'Damping broadens the peak.' }],
  masteryEvidence: [{ behavior: 'Predict the response on both sides of resonance.', indicatesUnderstandingOf: 'resonant response' }],
  requestedCapabilities: ['simulation.causalModel', 'visual.graph']
};

const document = WorldDocumentAuthoringSchema.parse({
  schemaVersion: '0.2.0',
  id: 'semantic-composition-test',
  name: 'Resonance Lab',
  version: 1,
  metadata: {
    learningWorld: {
      intent,
      experimentClosure: {
        predictionPrompt: 'Where will the response be largest?',
        learnerManipulation: 'Sweep the driving frequency.',
        observableEvidence: 'Watch the amplitude trace.',
        masteryEvidence: 'Explain why the response falls after the peak.'
      }
    }
  },
  entities: {
    system: {
      id: 'system',
      name: 'Driven system',
      transform: {
        position: [0, 0, 0],
        rotation: { type: 'quaternion', value: [0, 0, 0, 1] },
        scale: [1, 1, 1]
      },
      capabilities: [
        {
          id: 'model',
          type: 'simulation.causalModel',
          title: 'Resonance model',
          integrationStepSeconds: 0.02,
          parameters: [
            { id: 'damping', label: 'Damping', unit: 'ratio', value: 0.2, minimum: 0.05, maximum: 1, step: 0.05 },
            { id: 'driving-frequency', label: 'Driving frequency', unit: 'Hz', value: 2, minimum: 0.5, maximum: 8, step: 0.1 }
          ],
          states: [
            { id: 'phase', label: 'Phase', unit: 'rad', initialValue: 0 },
            { id: 'response-amplitude', label: 'Response amplitude', unit: 'm', initialValue: 0 }
          ],
          relationships: [
            { id: 'response', type: 'first-order-response', inputId: 'driving-frequency', outputStateId: 'response-amplitude', gain: 1, baseline: 0, timeConstantSeconds: 0.5 },
            { id: 'phase-response', type: 'linear', inputId: 'damping', outputStateId: 'phase', gain: 1, offset: 0 }
          ]
        },
        {
          id: 'graph',
          type: 'visual.graph',
          title: 'Response',
          xAxisLabel: 'Time',
          yAxisLabel: 'Amplitude',
          historySeconds: 20,
          series: [{ stateId: 'response-amplitude', label: 'Amplitude', color: '#67e8f9' }]
        }
      ]
    }
  }
});

describe('composeSemanticExperience', () => {
  it('uses executable causal links to prioritize the control and primary observable', () => {
    const composition = composeSemanticExperience(document);

    expect(composition.parameters[0].parameter.id).toBe('driving-frequency');
    expect(composition.observables[0]).toMatchObject({
      concept: 'response amplitude',
      importance: 'primary',
      stateId: 'response-amplitude'
    });
    expect(composition.primaryPath).toEqual({
      cause: 'driving frequency',
      effect: 'response amplitude',
      target: 'Explain how driving frequency changes a resonant response.',
      relationship: 'produces a peaked response in'
    });
    expect(composition.hasCausalGraph).toBe(true);
  });

  it('keeps secondary evidence behind the primary observable', () => {
    const composition = composeSemanticExperience(document);
    expect(composition.observables.map(observable => observable.importance)).toEqual(['primary', 'secondary']);
  });
});
