import { z } from 'zod';
import { WorldCommandSchema } from '../commands/schema';
import { WorldDocumentAuthoringSchema } from '../document/schema';

export const RepresentationModeSchema = z.enum([
  'spatial-3d',
  'graph',
  'sound',
  'network',
  'timeline',
  'symbolic',
  'hybrid'
]);

export const LearningWorldIntentSchema = z.object({
  learningGoal: z.string().min(1),
  phenomenon: z.object({
    description: z.string().min(1),
    governingIdeas: z.array(z.string().min(1)).min(1),
    prerequisites: z.array(z.string().min(1))
  }),
  learnerModel: z.object({
    likelyMisconceptions: z.array(z.string().min(1)).min(1),
    assumedKnowledge: z.array(z.string().min(1)),
    uncertainty: z.array(z.string().min(1))
  }),
  experientialThesis: z.string().min(1),
  representation: z.object({
    primaryMode: RepresentationModeSchema,
    supportingModes: z.array(RepresentationModeSchema),
    rationale: z.string().min(1),
    threeDimensionalityIsNecessary: z.boolean()
  }),
  causalStructure: z.array(z.object({
    variable: z.string().min(1),
    affects: z.array(z.string().min(1)).min(1),
    relationship: z.string().min(1),
    observableEffect: z.string().min(1)
  })).min(1),
  manipulables: z.array(z.object({
    concept: z.string().min(1),
    action: z.string().min(1),
    expectedLearningValue: z.string().min(1)
  })).min(1),
  observables: z.array(z.object({
    concept: z.string().min(1),
    visualEncoding: z.string().min(1),
    importance: z.enum(['primary', 'secondary'])
  })).min(1),
  sceneStrategy: z.object({
    environment: z.string().min(1),
    entities: z.array(z.string().min(1)),
    spatialRelationships: z.array(z.string().min(1))
  }),
  discoverySequence: z.array(z.object({
    stage: z.string().min(1),
    learnerAction: z.string().min(1),
    intendedInsight: z.string().min(1)
  })).min(1),
  misconceptionTests: z.array(z.object({
    misconception: z.string().min(1),
    experiment: z.string().min(1),
    expectedDisconfirmation: z.string().min(1)
  })).min(1),
  counterfactuals: z.array(z.object({
    change: z.string().min(1),
    reason: z.string().min(1),
    intendedInsight: z.string().min(1)
  })).min(1),
  masteryEvidence: z.array(z.object({
    behavior: z.string().min(1),
    indicatesUnderstandingOf: z.string().min(1)
  })).min(1),
  requestedCapabilities: z.array(z.string().min(1)).min(1)
}).superRefine((intent, context) => {
  if (intent.representation.primaryMode === 'spatial-3d'
    && !intent.representation.threeDimensionalityIsNecessary) {
    context.addIssue({
      code: 'custom',
      path: ['representation', 'primaryMode'],
      message: 'spatial-3d may be primary only when threeDimensionalityIsNecessary is true'
    });
  }
});
export type LearningWorldIntent = z.infer<typeof LearningWorldIntentSchema>;

export const UnsupportedCapabilitySchema = z.object({
  type: z.literal('UNSUPPORTED_CAPABILITY'),
  requestedSemanticCapability: z.string().min(1),
  reason: z.string().min(1),
  availableAlternatives: z.array(z.string().min(1))
});
export type UnsupportedCapability = z.infer<typeof UnsupportedCapabilitySchema>;

export const ExperimentClosureSchema = z.object({
  predictionPrompt: z.string().min(1),
  learnerManipulation: z.string().min(1),
  observableEvidence: z.string().min(1),
  masteryEvidence: z.string().min(1)
});
export type ExperimentClosure = z.infer<typeof ExperimentClosureSchema>;

export const WorldCompilationResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('compiled'),
    document: WorldDocumentAuthoringSchema,
    summary: z.string().min(1),
    compiledCapabilities: z.array(z.string().min(1)).min(1),
    experimentClosure: ExperimentClosureSchema
  }),
  z.object({
    status: z.literal('unsupported'),
    unsupported: z.array(UnsupportedCapabilitySchema).min(1),
    alternateRepresentation: z.string().min(1).optional()
  })
]);
export type WorldCompilationResult = z.infer<typeof WorldCompilationResultSchema>;

export const WorldCriticIssueSchema = z.object({
  category: z.enum([
    'conceptual-correctness',
    'causal-clarity',
    'manipulability',
    'observability',
    'experimental-value',
    'misconception-handling',
    'visual-legibility',
    'generativity',
    'pedagogical-closure'
  ]),
  severity: z.enum(['low', 'medium', 'high', 'blocking']),
  evidence: z.string().min(1),
  recommendation: z.string().min(1)
});
export type WorldCriticIssue = z.infer<typeof WorldCriticIssueSchema>;

export const WorldCriticResultSchema = z.object({
  scores: z.object({
    conceptualCorrectness: z.number().min(0).max(1),
    causalClarity: z.number().min(0).max(1),
    manipulability: z.number().min(0).max(1),
    observability: z.number().min(0).max(1),
    experimentalValue: z.number().min(0).max(1),
    misconceptionHandling: z.number().min(0).max(1),
    visualLegibility: z.number().min(0).max(1),
    generativity: z.number().min(0).max(1),
    pedagogicalClosure: z.number().min(0).max(1)
  }),
  issues: z.array(WorldCriticIssueSchema),
  shouldRevise: z.boolean(),
  convergenceReason: z.string().min(1)
});
export type WorldCriticResult = z.infer<typeof WorldCriticResultSchema>;

export const LearnerActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('parameter-change'), parameterId: z.string().min(1), value: z.number().finite(), timestampMs: z.number().nonnegative() }),
  z.object({ type: z.literal('world-command'), commandType: z.string().min(1), targetEntityId: z.string().optional(), timestampMs: z.number().nonnegative() }),
  z.object({ type: z.literal('play'), timestampMs: z.number().nonnegative() }),
  z.object({ type: z.literal('reset'), timestampMs: z.number().nonnegative() }),
  z.object({ type: z.literal('prediction'), text: z.string().min(1), timestampMs: z.number().nonnegative() }),
  z.object({ type: z.literal('explanation'), text: z.string().min(1), timestampMs: z.number().nonnegative() })
]);
export type LearnerAction = z.infer<typeof LearnerActionSchema>;

export const LearnerEpisodeSchema = z.object({
  actions: z.array(LearnerActionSchema),
  observations: z.array(z.object({ text: z.string().min(1), timestampMs: z.number().nonnegative() })),
  conceptualErrors: z.array(z.object({ concept: z.string().min(1), evidence: z.string().min(1) })),
  masterySignals: z.array(z.object({ concept: z.string().min(1), evidence: z.string().min(1), strength: z.number().min(0).max(1) }))
});
export type LearnerEpisode = z.infer<typeof LearnerEpisodeSchema>;

export const LearnerModelUpdateSchema = z.object({
  inferredUnderstanding: z.array(z.string().min(1)),
  unresolvedMisconceptions: z.array(z.string().min(1)),
  evidenceQuality: z.enum(['insufficient', 'weak', 'moderate', 'strong']),
  recommendedWorldChange: z.enum([
    'none',
    'expose-variable',
    'introduce-perturbation',
    'remove-visual-aid',
    'create-counterexample',
    'ask-prediction',
    'introduce-noise',
    'reverse-scenario',
    'add-boundary-condition',
    'move-to-quantitative'
  ]),
  rationale: z.string().min(1)
});
export type LearnerModelUpdate = z.infer<typeof LearnerModelUpdateSchema>;

export const NextExperimentDecisionSchema = z.object({
  action: LearnerModelUpdateSchema.shape.recommendedWorldChange,
  challenge: z.string().min(1),
  intendedEvidence: z.string().min(1),
  revisedIntent: LearningWorldIntentSchema.optional()
}).superRefine((decision, context) => {
  if (decision.action !== 'none' && !decision.revisedIntent) {
    context.addIssue({
      code: 'custom',
      path: ['revisedIntent'],
      message: 'A world-changing next experiment must include the revised semantic intent'
    });
  }
});
export type NextExperimentDecision = z.infer<typeof NextExperimentDecisionSchema>;

export const WorldActionResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('command'),
    text: z.string().min(1),
    reasoning: z.string().min(1),
    command: WorldCommandSchema
  }),
  z.object({
    kind: z.literal('explanation'),
    text: z.string().min(1),
    reasoning: z.string().min(1)
  }),
  z.object({
    kind: z.literal('world-request'),
    text: z.string().min(1),
    reasoning: z.string().min(1)
  })
]);
export type WorldActionResponse = z.infer<typeof WorldActionResponseSchema>;

export const ModelUsageSchema = z.object({
  promptTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
  cachedPromptTokens: z.number().int().nonnegative().optional(),
  thoughtsTokens: z.number().int().nonnegative().optional(),
  estimatedCostUsd: z.number().nonnegative().optional()
});
export type ModelUsage = z.infer<typeof ModelUsageSchema>;

export const IntelligenceStageTraceSchema = z.object({
  operation: z.string().min(1),
  role: z.string().min(1).optional(),
  requestType: z.enum(['structured-text', 'structured-multimodal']).optional(),
  requestId: z.string().min(1).optional(),
  model: z.string().min(1),
  startedAt: z.string().min(1),
  latencyMs: z.number().nonnegative(),
  attempt: z.number().int().positive(),
  status: z.enum(['success', 'error']),
  responseReceived: z.boolean().optional(),
  imageInput: z.object({
    present: z.boolean(),
    mimeType: z.string().min(1).optional(),
    encodedBytes: z.number().int().nonnegative().optional()
  }).optional(),
  inputSummary: z.string().min(1),
  output: z.unknown().optional(),
  error: z.string().optional(),
  usage: ModelUsageSchema.optional()
});
export type IntelligenceStageTrace = z.infer<typeof IntelligenceStageTraceSchema>;

export const GenerationMilestonesSchema = z.object({
  promptSubmittedAt: z.string().min(1),
  semanticIntentReadyMs: z.number().nonnegative().optional(),
  executableWorldReadyMs: z.number().nonnegative().optional(),
  firstRenderReadyMs: z.number().nonnegative().optional(),
  firstInteractionReadyMs: z.number().nonnegative().optional()
});
export type GenerationMilestones = z.infer<typeof GenerationMilestonesSchema>;

export const VisualCorrectionDecisionSchema = z.object({
  decidedAt: z.string().min(1),
  critiqueShouldRevise: z.boolean(),
  correctionApplied: z.boolean(),
  reason: z.string().min(1)
});
export type VisualCorrectionDecision = z.infer<typeof VisualCorrectionDecisionSchema>;

export const WorldIntelligenceTraceSchema = z.object({
  traceId: z.string().min(1),
  learnerPrompt: z.string().min(1),
  stages: z.array(IntelligenceStageTraceSchema),
  validationFailures: z.array(z.string()),
  visualCritiques: z.array(WorldCriticResultSchema),
  visualCorrectionDecisions: z.array(VisualCorrectionDecisionSchema).optional(),
  milestones: GenerationMilestonesSchema.optional(),
  fallbackUsed: z.boolean(),
  finalStatus: z.enum(['pending', 'success', 'unsupported', 'failed'])
});
export type WorldIntelligenceTrace = z.infer<typeof WorldIntelligenceTraceSchema>;
