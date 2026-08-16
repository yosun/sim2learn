import { MasteryCurriculumItem, MasteryCurriculumItemSchema } from './types';
import { AnswerInterpretation } from '../schema';

const CONCEPT_ID = 'mechanics.momentum-conservation';

const conceptInterpretation: AnswerInterpretation = {
  kind: 'concept',
  conceptId: CONCEPT_ID,
  title: 'Linear Momentum Conservation',
  explanation: 'You correctly applied conservation of total linear momentum (Σp_initial = Σp_final): total momentum is strictly conserved in all isolated collisions, regardless of whether kinetic energy is conserved.'
};

const halvesVelocityMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'momentum.velocity-halves-on-target-mass',
  title: 'Velocity halves when target is heavier',
  explanation: 'Your answer divided speed by 2 instead of accounting for the total combined system mass (m1 + m2 = 3 kg).'
};

const energyLossDestroysMomentumMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'momentum.energy-loss-destroys-momentum',
  title: 'Energy dissipation destroys momentum',
  explanation: 'Your answer assumed that because kinetic energy was dissipated in an inelastic collision, momentum must also be destroyed. Momentum conservation is a fundamental law independent of kinetic energy conservation.'
};

const uncertainInterpretation: AnswerInterpretation = {
  kind: 'uncertain',
  conceptId: CONCEPT_ID,
  title: 'Uncertain prediction',
  explanation: 'You have not committed to a collision model yet. Run the gliders experiment to observe momentum conservation across elastic and inelastic collisions.'
};

export const momentumConservationCurriculum: MasteryCurriculumItem = MasteryCurriculumItemSchema.parse({
  id: 'curriculum.gre.momentum-conservation.01',
  conceptId: CONCEPT_ID,
  title: 'Mechanics: Total Linear Momentum Conservation in Collisions',
  learningObjective: 'Apply conservation of linear momentum to calculate post-collision velocities in isolated systems.',
  diagnosticQuestion: {
    id: 'gre.momentum.inelastic-collision.01',
    kind: 'diagnostic',
    source: 'Worldmatica GRE Physics Mechanics',
    stem: 'Glider 1 (m1 = 1 kg) moving at +6 m/s on a frictionless linear air track collides with stationary Glider 2 (m2 = 2 kg). The gliders latch together upon contact.',
    prompt: 'What is the final velocity of the coupled gliders after the collision?',
    objective: 'Calculate final velocity using total linear momentum conservation.',
    correctOptionId: 'plus-two-ms',
    options: [
      { id: 'plus-three-ms', label: '+3 m/s, because the target glider has twice the mass.', interpretation: halvesVelocityMisconception },
      { id: 'zero-ms', label: '0 m/s, because kinetic energy was completely dissipated in locking.', interpretation: energyLossDestroysMomentumMisconception },
      { id: 'plus-two-ms', label: '+2 m/s, because total momentum 1(6) = (1+2)v is conserved.', interpretation: conceptInterpretation }
    ]
  },
  transferQuestion: {
    id: 'gre.momentum.spacewalk-recoil.01',
    kind: 'transfer',
    source: 'Worldmatica GRE Physics Mechanics',
    stem: 'In deep space far from external gravitational forces, an untethered 80 kg astronaut throws a 4 kg tool package directly forward at +10 m/s relative to the spaceship.',
    prompt: 'What is the astronaut’s recoil velocity and the system’s total momentum?',
    objective: 'Transfer momentum conservation to a zero-gravity recoil scenario.',
    correctOptionId: 'recoil-05',
    options: [
      { id: 'recoil-00', label: '0 m/s recoil; total momentum becomes +40 Ns.', interpretation: energyLossDestroysMomentumMisconception },
      { id: 'recoil-10', label: '-10 m/s recoil; astronaut moves at equal speed backward.', interpretation: halvesVelocityMisconception },
      { id: 'recoil-05', label: '-0.5 m/s recoil; total momentum remains 0 Ns.', interpretation: conceptInterpretation }
    ]
  },
  misconceptionHypotheses: [
    {
      id: halvesVelocityMisconception.misconceptionId,
      title: halvesVelocityMisconception.title,
      explanation: halvesVelocityMisconception.explanation
    },
    {
      id: energyLossDestroysMomentumMisconception.misconceptionId,
      title: energyLossDestroysMomentumMisconception.title,
      explanation: energyLossDestroysMomentumMisconception.explanation
    }
  ],
  uncertainInterpretation
});
