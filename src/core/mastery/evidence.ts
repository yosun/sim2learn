import { WorldRuntime } from '../runtime/WorldRuntime';
import {
  DynamicExperimentEvidence,
  DynamicExperimentEvidenceSchema,
  ExplanatoryExperiment
} from './schema';

export type ExperimentPositionSnapshot = Map<string, [number, number, number]>;

export interface TelemetrySample {
  timestampSeconds: number;
  entityPositions: Record<string, [number, number, number]>;
  entityVelocities: Record<string, [number, number, number]>;
  observableValues: Record<string, number>;
}

export type TelemetryWindow = TelemetrySample[];

function round(value: number, decimals = 3): number {
  return Number(value.toFixed(decimals));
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

function velocityFor(runtime: WorldRuntime, entityId: string): [number, number, number] {
  const physicsState = runtime.physics?.getPhysicsState?.(entityId);
  const vel = physicsState?.linearVelocity ?? [0, 0, 0];
  return [round(vel[0]), round(vel[1]), round(vel[2])];
}

export function captureExperimentStart(runtime: WorldRuntime): ExperimentPositionSnapshot {
  return new Map(dynamicEntityIds(runtime).map(entityId => [entityId, positionFor(runtime, entityId)]));
}

export function sampleTelemetry(
  runtime: WorldRuntime,
  timestampSeconds: number
): TelemetrySample {
  const entityPositions: Record<string, [number, number, number]> = {};
  const entityVelocities: Record<string, [number, number, number]> = {};
  const observableValues: Record<string, number> = {};

  const entities = dynamicEntityIds(runtime);
  for (const id of entities) {
    entityPositions[id] = positionFor(runtime, id);
    entityVelocities[id] = velocityFor(runtime, id);
  }

  if (runtime.observables && typeof runtime.observables.getAllStates === 'function') {
    const states = runtime.observables.getAllStates();
    for (const [key, state] of states.entries()) {
      if (typeof state?.value === 'number' && Number.isFinite(state.value)) {
        observableValues[key] = round(state.value);
      }
    }
  }

  return {
    timestampSeconds,
    entityPositions,
    entityVelocities,
    observableValues
  };
}

export function captureExperimentEvidence(
  runtime: WorldRuntime,
  initialPositions: ExperimentPositionSnapshot,
  telemetryHistory?: TelemetryWindow,
  _experimentDesign?: ExplanatoryExperiment
): DynamicExperimentEvidence {
  const dynamicIds = dynamicEntityIds(runtime);
  const observations = dynamicIds.map(entityId => {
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

  // Extract windowed and contract-driven observable measurements
  const measurements: Array<{
    observableId: string;
    name?: string;
    unit?: string;
    initialValue?: number;
    currentValue?: number;
    minValue?: number;
    maxValue?: number;
    meanValue?: number;
    periodEstimate?: number;
    isConserved?: boolean;
    isBound?: boolean;
    samplesCount?: number;
  }> = [];

  const declaredObservables = runtime.document.observables || [];
  const observableIds = new Set<string>([
    ...declaredObservables.map(o => o.id),
    ...(runtime.observables && typeof runtime.observables.getAllStates === 'function'
      ? (Array.from(runtime.observables.getAllStates().keys()) as string[])
      : [])
  ]);

  if (telemetryHistory && telemetryHistory.length > 0) {
    for (const obsId of observableIds) {
      const series = telemetryHistory
        .map(sample => sample.observableValues[obsId])
        .filter((val): val is number => val !== undefined && Number.isFinite(val));

      if (series.length > 0) {
        const initialValue = series[0];
        const currentValue = series[series.length - 1];
        const minValue = Math.min(...series);
        const maxValue = Math.max(...series);
        const meanValue = round(series.reduce((a, b) => a + b, 0) / series.length);
        const maxDelta = maxValue - minValue;
        const meanAbs = Math.abs(meanValue) || 1.0;
        const isConserved = maxDelta / meanAbs < 0.05;

        // Peak detector for oscillation period estimation
        let periodEstimate: number | undefined;
        const times = telemetryHistory.map(s => s.timestampSeconds);
        const peaks: number[] = [];
        for (let i = 1; i < series.length - 1; i++) {
          if (series[i] > series[i - 1] && series[i] > series[i + 1] && series[i] > meanValue) {
            peaks.push(times[i]);
          }
        }
        if (peaks.length >= 2) {
          const intervals = [];
          for (let i = 1; i < peaks.length; i++) intervals.push(peaks[i] - peaks[i - 1]);
          periodEstimate = round(intervals.reduce((a, b) => a + b, 0) / intervals.length);
        }

        const declared = declaredObservables.find(o => o.id === obsId);
        measurements.push({
          observableId: obsId,
          name: (declared as any)?.name ?? obsId,
          unit: declared?.unit,
          initialValue: round(initialValue),
          currentValue: round(currentValue),
          minValue: round(minValue),
          maxValue: round(maxValue),
          meanValue,
          periodEstimate,
          isConserved,
          isBound: Number.isFinite(maxValue) && maxValue < 1e5,
          samplesCount: series.length
        });
      }
    }
  } else if (runtime.observables && typeof runtime.observables.getAllStates === 'function') {
    const states = runtime.observables.getAllStates();
    for (const [key, state] of states.entries()) {
      if (typeof state?.value === 'number' && Number.isFinite(state.value)) {
        const declared = declaredObservables.find(o => o.id === key);
        measurements.push({
          observableId: key,
          name: (declared as any)?.name ?? key,
          unit: declared?.unit,
          currentValue: round(state.value),
          samplesCount: 1
        });
      }
    }
  }

  let summary = `Captured live motion evidence from ${observations.length} dynamic ${observations.length === 1 ? 'entity' : 'entities'}.`;
  if (measurements.length > 0) {
    const obsSummaries = measurements.slice(0, 3).map(m => {
      if (m.isConserved !== undefined && m.isConserved) return `${m.name || m.observableId} is strictly conserved (mean=${m.meanValue}${m.unit || ''})`;
      if (m.periodEstimate !== undefined) return `${m.name || m.observableId} period ≈ ${m.periodEstimate}s`;
      if (m.currentValue !== undefined) return `${m.name || m.observableId}=${m.currentValue}${m.unit || ''}`;
      return m.name || m.observableId;
    });
    summary += ` Live observables: ${obsSummaries.join(', ')}.`;
  }

  return DynamicExperimentEvidenceSchema.parse({
    summary,
    observations,
    comparisons,
    ...(measurements.length > 0 ? { measurements } : {})
  });
}
