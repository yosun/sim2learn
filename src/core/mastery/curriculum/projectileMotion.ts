import { MasteryCurriculumItem, MasteryCurriculumItemSchema } from './types';
import { AnswerInterpretation } from '../schema';

const CONCEPT_ID = 'projectile-motion.independent-components';

const conceptInterpretation: AnswerInterpretation = {
  kind: 'concept',
  conceptId: CONCEPT_ID,
  title: 'Independent motion components',
  explanation: 'You treated vertical fall time as independent of horizontal speed when air resistance is ignored.'
};

const coupledSpeedMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'projectile-motion.horizontal-speed-changes-fall-time',
  title: 'Horizontal speed changes fall time',
  explanation: 'Your answer couples horizontal speed to vertical acceleration. Gravity changes the vertical velocity equally for both balls.'
};

const distanceCompletionMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'projectile-motion.must-complete-horizontal-distance',
  title: 'A projectile must finish its horizontal trip',
  explanation: 'Your answer treats landing like completing a path. Landing occurs when vertical position reaches the ground, regardless of horizontal distance.'
};

const insufficientDataMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'projectile-motion.requires-extra-properties',
  title: 'Extra properties determine fall time',
  explanation: 'For equal release height and zero initial vertical velocity, gravity fixes the fall time; mass and horizontal speed are not needed.'
};

const uncertainInterpretation: AnswerInterpretation = {
  kind: 'uncertain',
  conceptId: CONCEPT_ID,
  title: 'Uncertain prediction',
  explanation: 'You have not committed to a causal explanation yet. Choose a possibility below or describe what feels unclear.'
};

export const projectileMotionCurriculum: MasteryCurriculumItem = MasteryCurriculumItemSchema.parse({
  id: 'curriculum.gre.projectile-motion.01',
  conceptId: CONCEPT_ID,
  title: 'Projectile Motion: Horizontal Independence',
  learningObjective: 'Predict vertical motion independently from horizontal motion in projectile dynamics.',
  diagnosticQuestion: {
    id: 'gre.projectile.horizontal-speed.01',
    kind: 'diagnostic',
    source: 'Worldmatica GRE Physics prototype',
    stem: 'Two identical balls leave the edge of the same cliff at the same instant. Ball A is launched horizontally at speed v; Ball B is launched horizontally at speed 2v. Air resistance is negligible.',
    prompt: 'Which ball reaches the ground first?',
    objective: 'Predict vertical motion independently from horizontal motion.',
    correctOptionId: 'same-time',
    options: [
      { id: 'ball-b', label: 'Ball B, because it is moving faster.', interpretation: coupledSpeedMisconception },
      { id: 'ball-a', label: 'Ball A, because it travels a shorter horizontal distance.', interpretation: distanceCompletionMisconception },
      { id: 'same-time', label: 'They reach the ground at the same time.', interpretation: conceptInterpretation },
      { id: 'need-more-data', label: 'There is not enough information without their masses.', interpretation: insufficientDataMisconception }
    ]
  },
  transferQuestion: {
    id: 'gre.projectile.aircraft-transfer.01',
    kind: 'transfer',
    source: 'Worldmatica GRE Physics prototype',
    stem: 'At the same instant, one package is released from an airplane moving horizontally and an identical package is released from a hovering aircraft at the same altitude. Both have zero initial vertical velocity, and air resistance is negligible.',
    prompt: 'Compared with the package from the hovering aircraft, when does the airplane package reach the ground?',
    objective: 'Transfer component independence to a novel projectile context.',
    correctOptionId: 'same-time',
    options: [
      { id: 'earlier', label: 'Earlier, because its total speed is greater.', interpretation: coupledSpeedMisconception },
      { id: 'later', label: 'Later, because it follows a longer path.', interpretation: distanceCompletionMisconception },
      { id: 'same-time', label: 'At the same time.', interpretation: conceptInterpretation },
      { id: 'need-mass', label: 'It depends on the package masses.', interpretation: insufficientDataMisconception }
    ]
  },
  misconceptionHypotheses: [
    {
      id: coupledSpeedMisconception.misconceptionId,
      title: coupledSpeedMisconception.title,
      explanation: coupledSpeedMisconception.explanation
    },
    {
      id: distanceCompletionMisconception.misconceptionId,
      title: distanceCompletionMisconception.title,
      explanation: distanceCompletionMisconception.explanation
    },
    {
      id: insufficientDataMisconception.misconceptionId,
      title: insufficientDataMisconception.title,
      explanation: insufficientDataMisconception.explanation
    }
  ],
  uncertainInterpretation
});
