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

export const AnswerInterpretationSchema = z.discriminatedUnion('kind', [
  ConceptInterpretationSchema,
  MisconceptionInterpretationSchema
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
  strategy: z.literal('controlled_comparison'),
  explanatoryGoal: z.string().min(1),
  controlledVariables: z.array(z.string().min(1)).min(1),
  independentVariable: z.string().min(1),
  dependentVariable: z.string().min(1),
  interactionPrompt: z.string().min(1),
  expectedEvidence: z.string().min(1)
});

export const LearnerResponseSchema = z.object({
  questionId: z.string().min(1),
  optionId: z.string().min(1),
  correct: z.boolean()
});

export const ExperimentEvidenceSchema = z.object({
  verticalSeparationMeters: z.number().nonnegative(),
  fastHorizontalTravelMeters: z.number().nonnegative(),
  slowHorizontalTravelMeters: z.number().nonnegative()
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
export type ExperimentEvidence = z.infer<typeof ExperimentEvidenceSchema>;
export type MasteryAssessment = z.infer<typeof MasteryAssessmentSchema>;
export type MasteryEvent = z.infer<typeof MasteryEventSchema>;
export type MasterySession = z.infer<typeof MasterySessionSchema>;
