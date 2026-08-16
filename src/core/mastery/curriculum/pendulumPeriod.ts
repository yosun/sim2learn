import { MasteryCurriculumItem, MasteryCurriculumItemSchema } from './types';
import { AnswerInterpretation } from '../schema';

const CONCEPT_ID = 'pendulum.mass-invariance';

const conceptInterpretation: AnswerInterpretation = {
  kind: 'concept',
  conceptId: CONCEPT_ID,
  title: 'Pendulum Period Mass Invariance',
  explanation: 'You correctly recognized that the period of a simple pendulum depends strictly on length and gravity (T = 2π√(L/g)), independent of bob mass.'
};

const heavierFasterMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'pendulum.heavier-bob-swings-faster',
  title: 'Heavier bob swings faster',
  explanation: 'Your answer treats gravitational force as increasing acceleration. Because inertial mass equals gravitational mass, both cancel in Newton’s second law, leaving angular acceleration invariant to mass.'
};

const lighterFasterMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'pendulum.lighter-bob-has-less-inertia',
  title: 'Lighter bob has less inertia',
  explanation: 'Your answer focuses on inertial resistance without considering that gravitational restoring torque scales proportionally with mass.'
};

const uncertainInterpretation: AnswerInterpretation = {
  kind: 'uncertain',
  conceptId: CONCEPT_ID,
  title: 'Uncertain prediction',
  explanation: 'You have not committed to an oscillation model yet. Run the comparison world to observe the two bobs side by side.'
};

export const pendulumPeriodCurriculum: MasteryCurriculumItem = MasteryCurriculumItemSchema.parse({
  id: 'curriculum.gre.pendulum-period.01',
  conceptId: CONCEPT_ID,
  title: 'Simple Pendulum: Period vs Mass Invariance',
  learningObjective: 'Demonstrate that the oscillation period of a simple pendulum is independent of bob mass for small angles.',
  diagnosticQuestion: {
    id: 'gre.pendulum.mass-dependence.01',
    kind: 'diagnostic',
    source: 'Worldmatica GRE Physics Mechanics',
    stem: 'Two simple pendulums of identical string length L = 1.5 m have bobs of mass m = 0.2 kg and M = 2.0 kg. Both are released from rest at initial angle θ = 8°. Air resistance is negligible.',
    prompt: 'Which pendulum completes one full oscillation cycle first?',
    objective: 'Recognize that simple pendulum period is independent of bob mass.',
    correctOptionId: 'same-period',
    options: [
      { id: 'heavy-faster', label: 'The 2.0 kg pendulum, because greater gravitational force accelerates it faster.', interpretation: heavierFasterMisconception },
      { id: 'light-faster', label: 'The 0.2 kg pendulum, because it has less inertia to overcome.', interpretation: lighterFasterMisconception },
      { id: 'same-period', label: 'They complete the cycle at the exact same time (T ≈ 2.46 s).', interpretation: conceptInterpretation }
    ]
  },
  transferQuestion: {
    id: 'gre.pendulum.mars-transfer.01',
    kind: 'transfer',
    source: 'Worldmatica GRE Physics Mechanics',
    stem: 'A grandfather clock operates with a simple pendulum. If the brass bob is replaced by a wooden bob of 1/5th the mass while keeping the string length exactly the same, how will the clock run?',
    prompt: 'How will the clock ticking rate change?',
    objective: 'Transfer mass invariance of pendulum period to a practical timing device.',
    correctOptionId: 'same-rate',
    options: [
      { id: 'runs-slower', label: 'It will run slower because the lighter bob has less downward pull.', interpretation: heavierFasterMisconception },
      { id: 'runs-faster', label: 'It will run faster because the lighter bob accelerates more easily.', interpretation: lighterFasterMisconception },
      { id: 'same-rate', label: 'It will maintain the exact same ticking rate.', interpretation: conceptInterpretation }
    ]
  },
  misconceptionHypotheses: [
    {
      id: heavierFasterMisconception.misconceptionId,
      title: heavierFasterMisconception.title,
      explanation: heavierFasterMisconception.explanation
    },
    {
      id: lighterFasterMisconception.misconceptionId,
      title: lighterFasterMisconception.title,
      explanation: lighterFasterMisconception.explanation
    }
  ],
  uncertainInterpretation
});
