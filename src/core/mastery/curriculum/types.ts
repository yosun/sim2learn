import { z } from 'zod';
import {
  AnswerInterpretationSchema,
  MasteryQuestionSchema,
  MisconceptionHypothesisSchema
} from '../schema';

export const MasteryCurriculumItemSchema = z.object({
  id: z.string().min(1),
  conceptId: z.string().min(1),
  title: z.string().min(1),
  learningObjective: z.string().min(1),
  diagnosticQuestion: MasteryQuestionSchema,
  transferQuestion: MasteryQuestionSchema,
  misconceptionHypotheses: z.array(MisconceptionHypothesisSchema).min(1),
  uncertainInterpretation: AnswerInterpretationSchema.optional()
});

export type MasteryCurriculumItem = z.infer<typeof MasteryCurriculumItemSchema>;
