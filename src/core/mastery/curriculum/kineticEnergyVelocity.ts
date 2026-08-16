import { MasteryCurriculumItem, MasteryCurriculumItemSchema } from './types';
import { AnswerInterpretation } from '../schema';

const CONCEPT_ID = 'work-energy.velocity-squared-scaling';

const conceptInterpretation: AnswerInterpretation = {
  kind: 'concept',
  conceptId: CONCEPT_ID,
  title: 'Quadratic Kinetic Energy Scaling',
  explanation: 'You correctly applied the work-energy theorem (W = F·d = ΔKE): because kinetic energy scales quadratically with speed (KE = ½mv²), doubling speed quadruples braking distance.'
};

const linearScalingMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'work-energy.linear-velocity-proportionality',
  title: 'Linear velocity proportionality intuition',
  explanation: 'Your answer assumed stopping distance scales linearly with speed (d ∝ v). However, stopping work equals kinetic energy, which scales quadratically with speed (KE = ½mv²).'
};

const squareRootMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'work-energy.square-root-scaling',
  title: 'Square-root scaling confusion',
  explanation: 'Your answer used a square root scaling factor (√2). Stopping distance is proportional to v², not √v.'
};

const uncertainInterpretation: AnswerInterpretation = {
  kind: 'uncertain',
  conceptId: CONCEPT_ID,
  title: 'Uncertain prediction',
  explanation: 'You have not committed to an energy scaling model yet. Observe the braking distance simulation to see the quadratic relationship.'
};

export const kineticEnergyVelocityCurriculum: MasteryCurriculumItem = MasteryCurriculumItemSchema.parse({
  id: 'curriculum.gre.kinetic-energy-velocity.01',
  conceptId: CONCEPT_ID,
  title: 'Work-Energy: Quadratic Kinetic Energy Scaling with Velocity',
  learningObjective: 'Apply the work-energy theorem to prove that kinetic energy and stopping distance scale with the square of speed.',
  diagnosticQuestion: {
    id: 'gre.work-energy.braking-distance.01',
    kind: 'diagnostic',
    source: 'Worldmatica GRE Physics Mechanics',
    stem: 'Car A moving at speed v = 10 m/s skids to a complete stop over distance d = 10 m under constant braking friction. An identical Car B travels at speed 2v = 20 m/s on the exact same road surface.',
    prompt: 'Under identical maximum braking friction, what is the stopping distance of Car B?',
    objective: 'Predict stopping distance using quadratic kinetic energy scaling.',
    correctOptionId: 'four-times',
    options: [
      { id: 'two-times', label: '20 m (2d), because initial speed is twice as great.', interpretation: linearScalingMisconception },
      { id: 'four-times', label: '40 m (4d), because kinetic energy is proportional to the square of speed (KE = ½mv²).', interpretation: conceptInterpretation },
      { id: 'sqrt-two', label: '14.1 m (√2 d), because braking force dissipates speed non-linearly.', interpretation: squareRootMisconception }
    ]
  },
  transferQuestion: {
    id: 'gre.work-energy.aircraft-runway.01',
    kind: 'transfer',
    source: 'Worldmatica GRE Physics Mechanics',
    stem: 'A commercial airplane touches down at 140 knots and requires a 1000 m runway to stop under reverse thrust. In an emergency, an identical aircraft touches down at 210 knots (1.5 times faster).',
    prompt: 'Assuming identical constant reverse retarding force, what runway length is required for the emergency landing?',
    objective: 'Transfer quadratic work-energy scaling to aircraft runway requirements.',
    correctOptionId: 'runway-2250',
    options: [
      { id: 'runway-1500', label: '1500 m (1.5x longer).', interpretation: linearScalingMisconception },
      { id: 'runway-2250', label: '2250 m (1.5² = 2.25x longer).', interpretation: conceptInterpretation },
      { id: 'runway-1225', label: '1225 m (√1.5x longer).', interpretation: squareRootMisconception }
    ]
  },
  misconceptionHypotheses: [
    {
      id: linearScalingMisconception.misconceptionId,
      title: linearScalingMisconception.title,
      explanation: linearScalingMisconception.explanation
    },
    {
      id: squareRootMisconception.misconceptionId,
      title: squareRootMisconception.title,
      explanation: squareRootMisconception.explanation
    }
  ],
  uncertainInterpretation
});
