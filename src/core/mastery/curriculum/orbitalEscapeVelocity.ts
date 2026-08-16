import { MasteryCurriculumItem, MasteryCurriculumItemSchema } from './types';
import { AnswerInterpretation } from '../schema';

const CONCEPT_ID = 'gravitation.orbital-mass-invariance';

const conceptInterpretation: AnswerInterpretation = {
  kind: 'concept',
  conceptId: CONCEPT_ID,
  title: 'Orbital Velocity Mass Invariance',
  explanation: 'You correctly recognized that circular orbital speed (v = √(GM/r)) and escape speed (v_esc = √(2GM/r)) depend only on the central body mass and orbital radius, strictly independent of satellite mass.'
};

const heavierNeedsFasterMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'gravitation.heavier-satellite-needs-higher-speed',
  title: 'Heavier satellite needs higher orbital speed',
  explanation: 'Your answer assumed that because gravitational attraction is greater for heavier satellites (F = G·M·m/r²), higher speed is required. Gravitational force and inertial resistance both scale proportionally with satellite mass m, cancelling out (v² / r = GM / r²).'
};

const heavierMovesSlowerMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'gravitation.heavier-satellite-moves-slower',
  title: 'Heavier satellite moves slower due to inertia',
  explanation: 'Your answer assumed heavier objects orbit slower. Satellite mass cancels out of the orbital equation of motion.'
};

const uncertainInterpretation: AnswerInterpretation = {
  kind: 'uncertain',
  conceptId: CONCEPT_ID,
  title: 'Uncertain prediction',
  explanation: 'You have not committed to an orbital mechanics model yet. Run the central gravity simulation to observe satellite orbital stability.'
};

export const orbitalEscapeVelocityCurriculum: MasteryCurriculumItem = MasteryCurriculumItemSchema.parse({
  id: 'curriculum.gre.orbital-escape-velocity.01',
  conceptId: CONCEPT_ID,
  title: 'Gravitation: Orbital Velocity and Mass Invariance',
  learningObjective: 'Apply Newtonian central gravitation to show that orbital velocity is independent of satellite mass.',
  diagnosticQuestion: {
    id: 'gre.gravitation.satellite-mass.01',
    kind: 'diagnostic',
    source: 'Worldmatica GRE Physics Gravitation',
    stem: 'Satellite A (m = 100 kg) maintains a stable circular orbit of radius R around a planet of mass M with speed v0. Satellite B has mass 2m = 200 kg in the exact same circular orbit of radius R.',
    prompt: 'What speed must Satellite B maintain to stay in the identical circular orbit?',
    objective: 'Recognize that circular orbital speed is independent of satellite mass.',
    correctOptionId: 'same-speed',
    options: [
      { id: 'faster-speed', label: '2 v0, because twice the mass requires twice the centrifugal support.', interpretation: heavierNeedsFasterMisconception },
      { id: 'slower-speed', label: 'v0 / √2, because heavier mass experiences more inertia.', interpretation: heavierMovesSlowerMisconception },
      { id: 'same-speed', label: 'Identical speed v0 = √(GM/R), because gravitational acceleration is independent of satellite mass.', interpretation: conceptInterpretation }
    ]
  },
  transferQuestion: {
    id: 'gre.gravitation.geosynchronous-transfer.01',
    kind: 'transfer',
    source: 'Worldmatica GRE Physics Gravitation',
    stem: 'A weather satellite in geosynchronous orbit (period T = 24 hours, altitude h = 35,786 km) is decommissioned and replaced by a next-generation communications satellite with 3 times the mass.',
    prompt: 'To maintain the exact same 24-hour orbital period and altitude, how must the orbital speed of the new satellite compare?',
    objective: 'Transfer orbital speed mass invariance to geosynchronous satellites.',
    correctOptionId: 'identical-speed',
    options: [
      { id: 'triple-speed', label: '3 times faster to counter greater gravitational attraction.', interpretation: heavierNeedsFasterMisconception },
      { id: 'one-third-speed', label: '1/3 the speed due to greater inertia.', interpretation: heavierMovesSlowerMisconception },
      { id: 'identical-speed', label: 'Exact same orbital speed v = √(GM/r).', interpretation: conceptInterpretation }
    ]
  },
  misconceptionHypotheses: [
    {
      id: heavierNeedsFasterMisconception.misconceptionId,
      title: heavierNeedsFasterMisconception.title,
      explanation: heavierNeedsFasterMisconception.explanation
    },
    {
      id: heavierMovesSlowerMisconception.misconceptionId,
      title: heavierMovesSlowerMisconception.title,
      explanation: heavierMovesSlowerMisconception.explanation
    }
  ],
  uncertainInterpretation
});
