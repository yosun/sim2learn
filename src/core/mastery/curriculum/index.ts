export * from './types';
export * from './projectileMotion';
export * from './pendulumPeriod';
export * from './kineticEnergyVelocity';
export * from './buoyancyDensity';
export * from './momentumConservation';
export * from './orbitalEscapeVelocity';

import { MasteryCurriculumItem } from './types';
import { projectileMotionCurriculum } from './projectileMotion';
import { pendulumPeriodCurriculum } from './pendulumPeriod';
import { kineticEnergyVelocityCurriculum } from './kineticEnergyVelocity';
import { buoyancyDensityCurriculum } from './buoyancyDensity';
import { momentumConservationCurriculum } from './momentumConservation';
import { orbitalEscapeVelocityCurriculum } from './orbitalEscapeVelocity';

export const ALL_CURRICULUM_FIXTURES: MasteryCurriculumItem[] = [
  projectileMotionCurriculum,
  pendulumPeriodCurriculum,
  kineticEnergyVelocityCurriculum,
  buoyancyDensityCurriculum,
  momentumConservationCurriculum,
  orbitalEscapeVelocityCurriculum
];

export class CurriculumRegistry {
  private static itemsByQuestionId = new Map<string, MasteryCurriculumItem>([
    [projectileMotionCurriculum.diagnosticQuestion.id, projectileMotionCurriculum],
    [projectileMotionCurriculum.transferQuestion.id, projectileMotionCurriculum],
    [pendulumPeriodCurriculum.diagnosticQuestion.id, pendulumPeriodCurriculum],
    [pendulumPeriodCurriculum.transferQuestion.id, pendulumPeriodCurriculum],
    [kineticEnergyVelocityCurriculum.diagnosticQuestion.id, kineticEnergyVelocityCurriculum],
    [kineticEnergyVelocityCurriculum.transferQuestion.id, kineticEnergyVelocityCurriculum],
    [buoyancyDensityCurriculum.diagnosticQuestion.id, buoyancyDensityCurriculum],
    [buoyancyDensityCurriculum.transferQuestion.id, buoyancyDensityCurriculum],
    [momentumConservationCurriculum.diagnosticQuestion.id, momentumConservationCurriculum],
    [momentumConservationCurriculum.transferQuestion.id, momentumConservationCurriculum],
    [orbitalEscapeVelocityCurriculum.diagnosticQuestion.id, orbitalEscapeVelocityCurriculum],
    [orbitalEscapeVelocityCurriculum.transferQuestion.id, orbitalEscapeVelocityCurriculum]
  ]);

  private static itemsById = new Map<string, MasteryCurriculumItem>(
    ALL_CURRICULUM_FIXTURES.map(item => [item.id, item])
  );

  public static getByQuestionId(questionId: string): MasteryCurriculumItem | undefined {
    return this.itemsByQuestionId.get(questionId);
  }

  public static getById(curriculumId: string): MasteryCurriculumItem | undefined {
    return this.itemsById.get(curriculumId);
  }

  public static register(item: MasteryCurriculumItem): void {
    this.itemsById.set(item.id, item);
    this.itemsByQuestionId.set(item.diagnosticQuestion.id, item);
    this.itemsByQuestionId.set(item.transferQuestion.id, item);
  }
}
