import { WorldRuntime } from '../runtime/WorldRuntime';
import { DynamicExperimentEvidence, DynamicExperimentEvidenceSchema } from './schema';

export type ExperimentPositionSnapshot = Map<string, [number, number, number]>;

function round(value: number): number {
  return Number(value.toFixed(3));
}

function dynamicEntityIds(runtime: WorldRuntime): string[] {
  return Object.values(runtime.document.entities)
    .filter(entity => entity.capabilities.some(capability => (
      capability.type === 'physics.rigidBody' && !capability.isStatic
    )))
    .map(entity => entity.id);
}

function positionFor(runtime: WorldRuntime, entityId: string): [number, number, number] {
  const runtimePosition = runtime.physics?.getTransform(entityId)?.position;
  const documentPosition = runtime.document.entities[entityId]?.transform?.position;
  const position = runtimePosition ?? documentPosition ?? [0, 0, 0];
  return [round(position[0]), round(position[1]), round(position[2])];
}

export function captureExperimentStart(runtime: WorldRuntime): ExperimentPositionSnapshot {
  return new Map(dynamicEntityIds(runtime).map(entityId => [entityId, positionFor(runtime, entityId)]));
}

export function captureExperimentEvidence(
  runtime: WorldRuntime,
  initialPositions: ExperimentPositionSnapshot
): DynamicExperimentEvidence {
  const observations = dynamicEntityIds(runtime).map(entityId => {
    const initialPositionMeters = initialPositions.get(entityId) ?? positionFor(runtime, entityId);
    const currentPositionMeters = positionFor(runtime, entityId);
    const displacementMeters = round(Math.hypot(
      currentPositionMeters[0] - initialPositionMeters[0],
      currentPositionMeters[1] - initialPositionMeters[1],
      currentPositionMeters[2] - initialPositionMeters[2]
    ));
    return {
      entityId,
      label: runtime.document.entities[entityId]?.name ?? entityId,
      initialPositionMeters,
      currentPositionMeters,
      displacementMeters
    };
  });

  if (observations.length === 0) {
    throw new Error('The generated experiment has no dynamic entities to observe.');
  }

  const comparisons = observations.length >= 2
    ? [{
        firstEntityId: observations[0].entityId,
        secondEntityId: observations[1].entityId,
        verticalSeparationMeters: round(Math.abs(
          observations[0].currentPositionMeters[1] - observations[1].currentPositionMeters[1]
        )),
        horizontalSeparationMeters: round(Math.hypot(
          observations[0].currentPositionMeters[0] - observations[1].currentPositionMeters[0],
          observations[0].currentPositionMeters[2] - observations[1].currentPositionMeters[2]
        ))
      }]
    : [];

  return DynamicExperimentEvidenceSchema.parse({
    summary: `Captured live motion evidence from ${observations.length} dynamic ${observations.length === 1 ? 'entity' : 'entities'}.`,
    observations,
    comparisons
  });
}
