import { MasteryCurriculumItem, MasteryCurriculumItemSchema } from './types';
import { AnswerInterpretation } from '../schema';

const CONCEPT_ID = 'fluids.archimedes-buoyancy';

const conceptInterpretation: AnswerInterpretation = {
  kind: 'concept',
  conceptId: CONCEPT_ID,
  title: 'Archimedes Buoyancy Principle',
  explanation: 'You correctly applied Archimedes’ principle: buoyant force (Fb = ρ_fluid · V_disp · g) depends strictly on displaced fluid volume and fluid density, independent of object density or submersion depth once fully submerged.'
};

const heavierMoreBuoyantMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'fluids.heavier-object-gets-more-buoyancy',
  title: 'Heavier object gets more buoyant force',
  explanation: 'Your answer confounded buoyant force with object weight. Buoyant force is the upward force exerted by the displaced fluid, which depends only on the displaced volume (V) and fluid density (ρ_f), not object mass.'
};

const depthDependentMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'fluids.buoyancy-increases-with-depth',
  title: 'Buoyant force increases with depth',
  explanation: 'Your answer treated hydrostatic pressure increase at depth as increasing buoyant force. In an incompressible fluid, the pressure DIFFERENCE across the object remains constant, so buoyant force does not increase with depth.'
};

const uncertainInterpretation: AnswerInterpretation = {
  kind: 'uncertain',
  conceptId: CONCEPT_ID,
  title: 'Uncertain prediction',
  explanation: 'You have not committed to a buoyant force model yet. Run the fluid experiment to see how wood and iron blocks behave in the fluid column.'
};

export const buoyancyDensityCurriculum: MasteryCurriculumItem = MasteryCurriculumItemSchema.parse({
  id: 'curriculum.gre.buoyancy-density.01',
  conceptId: CONCEPT_ID,
  title: 'Fluid Dynamics: Archimedes Principle and Density Equilibrium',
  learningObjective: 'Demonstrate that buoyant force on a submerged body depends on displaced fluid volume, not object mass or submersion depth.',
  diagnosticQuestion: {
    id: 'gre.fluids.submerged-buoyancy.01',
    kind: 'diagnostic',
    source: 'Worldmatica GRE Physics Fluids',
    stem: 'A solid block of balsa wood (ρ = 600 kg/m³) and a solid block of iron (ρ = 7800 kg/m³) have identical volume V = 0.01 m³. Both are held completely submerged 2 m underwater in a pool (ρ_water = 1000 kg/m³) and released.',
    prompt: 'At the instant of release while both are still fully submerged, how do the buoyant forces compare?',
    objective: 'Recognize that buoyant force depends on displaced volume, not object density.',
    correctOptionId: 'same-buoyancy',
    options: [
      { id: 'iron-more', label: 'The iron block experiences a larger buoyant force because it is heavier.', interpretation: heavierMoreBuoyantMisconception },
      { id: 'depth-more', label: 'The buoyant force on the iron block increases as it sinks deeper into higher hydrostatic pressure.', interpretation: depthDependentMisconception },
      { id: 'same-buoyancy', label: 'Both experience the exact same buoyant force (Fb = 98.1 N) because they displace equal volumes of water.', interpretation: conceptInterpretation }
    ]
  },
  transferQuestion: {
    id: 'gre.fluids.submarine-density-transfer.01',
    kind: 'transfer',
    source: 'Worldmatica GRE Physics Fluids',
    stem: 'A research submarine is neutrally buoyant in freshwater (ρ = 1000 kg/m³). It then moves into ocean saltwater (ρ = 1025 kg/m³).',
    prompt: 'To remain neutrally buoyant at the exact same depth without ascending, what must the submarine crew do?',
    objective: 'Transfer fluid density equilibrium to submarine ballast adjustments.',
    correctOptionId: 'take-ballast',
    options: [
      { id: 'expel-ballast', label: 'Expel ballast water to decrease total submarine mass.', interpretation: heavierMoreBuoyantMisconception },
      { id: 'dive-deeper', label: 'Dive deeper to reach higher hydrostatic pressure.', interpretation: depthDependentMisconception },
      { id: 'take-ballast', label: 'Take on ballast water to increase total submarine mass to match the greater saltwater buoyant force.', interpretation: conceptInterpretation }
    ]
  },
  misconceptionHypotheses: [
    {
      id: heavierMoreBuoyantMisconception.misconceptionId,
      title: heavierMoreBuoyantMisconception.title,
      explanation: heavierMoreBuoyantMisconception.explanation
    },
    {
      id: depthDependentMisconception.misconceptionId,
      title: depthDependentMisconception.title,
      explanation: depthDependentMisconception.explanation
    }
  ],
  uncertainInterpretation
});
