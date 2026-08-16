import { z } from 'zod';

export const MasteryStageSchema = z.enum([
  'diagnostic',
  'diagnosed',
  'experiment-ready',
  'experiment-running',
  'transfer',
  'complete'
]);

export const ConceptInterpretationSchema = z.object({
  kind: z.literal('concept'),
  conceptId: z.string().min(1),
  title: z.string().min(1),
  explanation: z.string().min(1)
});

export const MisconceptionInterpretationSchema = z.object({
  kind: z.literal('misconception'),
  conceptId: z.string().min(1),
  misconceptionId: z.string().min(1),
  title: z.string().min(1),
  explanation: z.string().min(1)
});

export const UncertainInterpretationSchema = z.object({
  kind: z.literal('uncertain'),
  conceptId: z.string().min(1),
  title: z.string().min(1),
  explanation: z.string().min(1)
});

export const AnswerInterpretationSchema = z.discriminatedUnion('kind', [
  ConceptInterpretationSchema,
  MisconceptionInterpretationSchema,
  UncertainInterpretationSchema
]);

export const QuestionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  interpretation: AnswerInterpretationSchema
});

export const MasteryQuestionSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['diagnostic', 'transfer']),
  source: z.string().min(1),
  stem: z.string().min(1),
  prompt: z.string().min(1),
  objective: z.string().min(1),
  correctOptionId: z.string().min(1),
  options: z.array(QuestionOptionSchema).min(2)
}).superRefine((question, context) => {
  const ids = question.options.map(option => option.id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: 'custom', message: 'Question option IDs must be unique', path: ['options'] });
  }
  if (!ids.includes(question.correctOptionId)) {
    context.addIssue({ code: 'custom', message: 'correctOptionId must reference an option', path: ['correctOptionId'] });
  }
});

export const ExplanatoryExperimentSchema = z.object({
  id: z.string().min(1),
  worldDocumentId: z.string().min(1),
  title: z.string().min(1).optional(),
  strategy: z.enum([
    'direct_observation',
    'controlled_comparison',
    'perturbation_comparison',
    'parameter_sweep',
    'threshold_comparison',
    'conservation_tracking',
    'trajectory_comparison'
  ]),
  explanatoryGoal: z.string().min(1),
  controlledVariables: z.array(z.string().min(1)).min(1),
  independentVariable: z.string().min(1),
  dependentVariable: z.string().min(1),
  interactionPrompt: z.string().min(1),
  expectedEvidence: z.string().min(1),
  variants: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    color: z.string().min(1).optional()
  })).optional(),
  generationPrompt: z.string().min(1).optional()
});

export const LearnerResponseSchema = z.object({
  questionId: z.string().min(1),
  optionId: z.string().min(1),
  correct: z.boolean(),
  uncertain: z.boolean().optional()
});

export const MisconceptionHypothesisSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  explanation: z.string().min(1)
});

export const LearnerExplanationRequestSchema = z.object({
  selectedHypothesisId: z.string().min(1).optional(),
  confusionText: z.string().trim().max(1000).optional()
});

export const ExplanatoryGenerationContextSchema = z.object({
  attemptId: z.string().min(1),
  learningObjective: z.string().min(1),
  originalQuestion: z.object({
    id: z.string().min(1),
    stem: z.string().min(1),
    prompt: z.string().min(1)
  }),
  learnerAnswer: z.object({
    optionId: z.string().min(1),
    label: z.string().min(1),
    correct: z.boolean(),
    uncertain: z.boolean()
  }),
  diagnosis: AnswerInterpretationSchema,
  misconceptionHypotheses: z.array(MisconceptionHypothesisSchema).min(1),
  learnerRequest: LearnerExplanationRequestSchema
});

const LegacyProjectileEvidenceSchema = z.object({
  verticalSeparationMeters: z.number().nonnegative(),
  fastHorizontalTravelMeters: z.number().nonnegative(),
  slowHorizontalTravelMeters: z.number().nonnegative()
});

export const ExperimentObservationSchema = z.object({
  entityId: z.string().min(1),
  label: z.string().min(1),
  initialPositionMeters: z.tuple([z.number(), z.number(), z.number()]),
  currentPositionMeters: z.tuple([z.number(), z.number(), z.number()]),
  displacementMeters: z.number().nonnegative()
});

export const ExperimentComparisonSchema = z.object({
  firstEntityId: z.string().min(1),
  secondEntityId: z.string().min(1),
  verticalSeparationMeters: z.number().nonnegative(),
  horizontalSeparationMeters: z.number().nonnegative()
});

export const WindowedMeasurementSchema = z.object({
  observableId: z.string().min(1),
  name: z.string().optional(),
  unit: z.string().optional(),
  initialValue: z.number().finite().optional(),
  currentValue: z.number().finite().optional(),
  minValue: z.number().finite().optional(),
  maxValue: z.number().finite().optional(),
  meanValue: z.number().finite().optional(),
  periodEstimate: z.number().nonnegative().optional(),
  isConserved: z.boolean().optional(),
  isBound: z.boolean().optional(),
  samplesCount: z.number().int().nonnegative().optional()
});

export const DynamicExperimentEvidenceSchema = z.object({
  summary: z.string().min(1),
  observations: z.array(ExperimentObservationSchema).min(1),
  comparisons: z.array(ExperimentComparisonSchema),
  measurements: z.array(WindowedMeasurementSchema).optional()
});

export const ExperimentEvidenceSchema = z.union([
  DynamicExperimentEvidenceSchema,
  LegacyProjectileEvidenceSchema
]);

export * from './modificationSchema';
import {
  ClarificationNeededSchema,
  ExperimentModificationIntentSchema,
  FollowUpClassificationTraceSchema,
  FollowUpProvenanceSchema
} from './modificationSchema';

export const ExplorationFollowUpSchema = z.object({
  prompt: z.string().trim().min(1).max(1000),
  outcome: z.enum(['command', 'regenerated-world', 'parameter-mutated', 'presentation-updated', 'contrast-amplified']),
  commandType: z.string().min(1).optional(),
  worldDocumentId: z.string().min(1).optional(),
  responseText: z.string().optional(),
  intent: ExperimentModificationIntentSchema.optional(),
  provenance: FollowUpProvenanceSchema.optional()
});

export const MasteryAssessmentSchema = z.object({
  preScore: z.number().int().min(0).max(1),
  postScore: z.number().int().min(0).max(1),
  delta: z.number().int().min(-1).max(1),
  status: z.enum(['improved', 'retained', 'needs-support']),
  summary: z.string().min(1)
});

const EventEnvelopeSchema = z.object({
  id: z.string().min(1),
  attemptId: z.string().min(1),
  occurredAt: z.string().datetime()
});

export const MasteryEventSchema = z.discriminatedUnion('type', [
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.session.started'),
    data: z.object({ entryQuestionId: z.string().min(1) })
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.diagnostic.submitted'),
    data: LearnerResponseSchema
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.diagnosis.identified'),
    data: z.object({ interpretation: AnswerInterpretationSchema })
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.explanation.requested'),
    data: z.object({ context: ExplanatoryGenerationContextSchema })
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.experiment.generated'),
    data: z.object({ experiment: ExplanatoryExperimentSchema })
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.experiment.interacted'),
    data: z.object({ action: z.enum(['run', 'reset', 'replay']), runNumber: z.number().int().positive() })
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.experiment.observed'),
    data: z.object({ experimentId: z.string().min(1), evidence: ExperimentEvidenceSchema })
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.exploration.clarification.requested'),
    data: z.object({
      prompt: z.string().min(1),
      clarification: ClarificationNeededSchema,
      classification: FollowUpClassificationTraceSchema.optional()
    })
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.exploration.followup.applied'),
    data: ExplorationFollowUpSchema
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.transfer.submitted'),
    data: LearnerResponseSchema
  }),
  EventEnvelopeSchema.extend({
    type: z.literal('mastery.assessment.completed'),
    data: MasteryAssessmentSchema
  })
]);

export const MasterySessionSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  attemptId: z.string().min(1),
  stage: MasteryStageSchema,
  entryQuestionId: z.string().min(1),
  transferQuestionId: z.string().min(1),
  diagnosticResponse: LearnerResponseSchema.optional(),
  diagnosis: AnswerInterpretationSchema.optional(),
  explanationContext: ExplanatoryGenerationContextSchema.optional(),
  experiment: ExplanatoryExperimentSchema.optional(),
  experimentRuns: z.number().int().nonnegative(),
  evidence: ExperimentEvidenceSchema.optional(),
  transferResponse: LearnerResponseSchema.optional(),
  assessment: MasteryAssessmentSchema.optional(),
  events: z.array(MasteryEventSchema)
});

export type MasteryStage = z.infer<typeof MasteryStageSchema>;
export type AnswerInterpretation = z.infer<typeof AnswerInterpretationSchema>;
export type MasteryQuestion = z.infer<typeof MasteryQuestionSchema>;
export type ExplanatoryExperiment = z.infer<typeof ExplanatoryExperimentSchema>;
export type LearnerResponse = z.infer<typeof LearnerResponseSchema>;
export type LearnerExplanationRequest = z.infer<typeof LearnerExplanationRequestSchema>;
export type ExplanatoryGenerationContext = z.infer<typeof ExplanatoryGenerationContextSchema>;
export type ExperimentEvidence = z.infer<typeof ExperimentEvidenceSchema>;
export type DynamicExperimentEvidence = z.infer<typeof DynamicExperimentEvidenceSchema>;
export type ExplorationFollowUp = z.infer<typeof ExplorationFollowUpSchema>;
export type MasteryAssessment = z.infer<typeof MasteryAssessmentSchema>;
export type MasteryEvent = z.infer<typeof MasteryEventSchema>;
export type MasterySession = z.infer<typeof MasterySessionSchema>;
