import { z } from 'zod';
import { Vector3Schema } from '../document/schema';

export const ParameterChangeIntentSchema = z.object({
  type: z.literal('parameter_change'),
  target: z.string().min(1), // e.g. 'gravity', 'velocity', 'mass', 'stiffness', 'angle'
  operation: z.enum(['increase', 'decrease', 'set', 'invert', 'scale']),
  targetEntityId: z.string().optional(),
  value: z.number().optional(),
  scaleFactor: z.number().positive().optional(),
  magnitude: z.enum(['subtle', 'moderate', 'extreme']).default('moderate'),
  description: z.string().min(1).optional()
}).superRefine((intent, ctx) => {
  if (intent.operation === 'scale' && intent.scaleFactor === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['scaleFactor'],
      message: 'scaleFactor is required when operation is scale'
    });
  }
});

export const PresentationChangeIntentSchema = z.object({
  type: z.literal('presentation_change'),
  layout: z.enum(['side_by_side', 'overlay', 'stacked', 'separated']).default('side_by_side'),
  visualSeparationMeters: z.number().positive().default(3.0),
  emphasis: z.string().optional(),
  cameraFocus: z.enum(['all_variants', 'variant_a', 'variant_b', 'center']).optional(),
  targetEntityIds: z.array(z.string().min(1)).optional()
});

export const ContrastChangeIntentSchema = z.object({
  type: z.literal('contrast_change'),
  target: z.string().optional(), // Independent variable to amplify
  magnitude: z.enum(['subtle', 'strong', 'extreme']).default('strong'),
  preserveControlledVariables: z.boolean().optional()
});

export const ComparisonRequestIntentSchema = z.object({
  type: z.literal('comparison_request'),
  variable: z.string().min(1),
  controlledVariables: z.array(z.string()).optional()
});

export const ExplanatoryQuestionIntentSchema = z.object({
  type: z.literal('explanatory_question'),
  claimOrQuestion: z.string().min(1),
  targetVariable: z.string().optional(),
  focusConcept: z.string().optional(),
  relatedVariables: z.array(z.string().min(1)).optional()
});

export const ExperimentModificationIntentSchema = z.discriminatedUnion('type', [
  ParameterChangeIntentSchema,
  PresentationChangeIntentSchema,
  ContrastChangeIntentSchema,
  ComparisonRequestIntentSchema,
  ExplanatoryQuestionIntentSchema
]);

export type ParameterChangeIntent = z.infer<typeof ParameterChangeIntentSchema>;
export type PresentationChangeIntent = z.infer<typeof PresentationChangeIntentSchema>;
export type ContrastChangeIntent = z.infer<typeof ContrastChangeIntentSchema>;
export type ComparisonRequestIntent = z.infer<typeof ComparisonRequestIntentSchema>;
export type ExplanatoryQuestionIntent = z.infer<typeof ExplanatoryQuestionIntentSchema>;
export type ExperimentModificationIntent = z.infer<typeof ExperimentModificationIntentSchema>;

export const ClarificationOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  intent: ExperimentModificationIntentSchema
});

export const ClarificationNeededSchema = z.object({
  question: z.string().min(1),
  options: z.array(ClarificationOptionSchema).min(1),
  ambiguityReason: z.string().min(1)
});

export type ClarificationOption = z.infer<typeof ClarificationOptionSchema>;
export type ClarificationNeeded = z.infer<typeof ClarificationNeededSchema>;

export const IntentClassificationProvenanceSchema = z.object({
  source: z.enum(['llm', 'fallback']),
  model: z.string().min(1).optional(),
  disposition: z.enum(['accepted', 'normalized', 'invalid', 'api-unavailable']),
  normalizationNotes: z.array(z.string()).default([]),
  invalidReasons: z.array(z.string()).default([]),
  modelConfidence: z.number().min(0).max(1).optional(),
  modelReasoning: z.string().min(1).optional()
});

export type IntentClassificationProvenance = z.infer<typeof IntentClassificationProvenanceSchema>;

export const IntentClassificationResultSchema = z.object({
  intent: ExperimentModificationIntentSchema.optional(),
  needsClarification: ClarificationNeededSchema.optional(),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(1),
  provenance: IntentClassificationProvenanceSchema.optional()
}).superRefine((data, ctx) => {
  if (!data.intent && !data.needsClarification) {
    ctx.addIssue({
      code: 'custom',
      message: 'Either intent or needsClarification must be provided'
    });
  }
});

export type IntentClassificationResult = z.infer<typeof IntentClassificationResultSchema>;

export const ActiveExperimentContextSchema = z.object({
  variants: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    entityId: z.string().optional(),
    color: z.string().optional()
  })),
  activeIndependentVariable: z.string().optional(),
  controlledVariables: z.array(z.string()).default([]),
  presentationState: z.object({
    layout: z.enum(['side_by_side', 'overlay', 'stacked', 'separated', 'default']),
    visualOffsets: z.record(z.string(), Vector3Schema).optional()
  }).default({ layout: 'default' }),
  recentLearnerActions: z.array(z.string()).default([]),
  explanatoryGoal: z.string().min(1),
  strategy: z.string().optional()
});

export type ActiveExperimentContext = z.infer<typeof ActiveExperimentContextSchema>;

export const FollowUpClassificationTraceSchema = z.object({
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(1),
  provenance: IntentClassificationProvenanceSchema.optional()
});

export type FollowUpClassificationTrace = z.infer<typeof FollowUpClassificationTraceSchema>;

export const FollowUpProvenanceSchema = z.object({
  learnerUtterance: z.string().min(1),
  classifiedIntent: ExperimentModificationIntentSchema.optional(),
  classification: FollowUpClassificationTraceSchema.optional(),
  clarificationRequest: ClarificationNeededSchema.optional(),
  clarificationResolution: z.string().optional(),
  deterministicOperation: z.string().min(1),
  affectedState: z.object({
    parameters: z.record(z.string(), z.unknown()).optional(),
    visualLayout: z.string().optional(),
    independentVariable: z.string().optional(),
    worldDocumentId: z.string().optional()
  }),
  resultingEvidenceSummary: z.string().optional()
});

export type FollowUpProvenance = z.infer<typeof FollowUpProvenanceSchema>;
