import { describe, expect, it } from 'vitest';
import { CanonicalWorldDocumentSchema } from '../document/schema';
import { WorldRuntime } from '../runtime/WorldRuntime';
import projectileFixture from '../../worlds/projectile-speed-comparison/projectile-speed-comparison.world.json';
import {
  captureExperimentEvidence,
  captureExperimentStart,
  sampleTelemetry,
  TelemetryWindow
} from './evidence';
import { DynamicExperimentEvidenceSchema } from './schema';

describe('Generic Contract-Driven Evidence Capture', () => {
  it('captures initial positions and computes spatial comparisons and displacements', () => {
    const doc = CanonicalWorldDocumentSchema.parse(projectileFixture);
    const runtime = new WorldRuntime(doc);
    const start = captureExperimentStart(runtime);

    expect(start.size).toBe(2);
    expect(start.get('slow-ball')).toEqual([-6, 5, 0]);
    expect(start.get('fast-ball')).toEqual([-4, 5, 0]);

    // Simulate some motion
    const slowRb = runtime.document.entities['slow-ball']?.transform!;
    const fastRb = runtime.document.entities['fast-ball']?.transform!;
    slowRb.position = [4, 0, 0];
    fastRb.position = [8, 0, 0];

    const evidence = captureExperimentEvidence(runtime, start);
    expect(evidence.observations).toHaveLength(2);
    expect(evidence.comparisons).toHaveLength(1);
    expect(evidence.comparisons[0].horizontalSeparationMeters).toBe(4);
    expect(evidence.comparisons[0].verticalSeparationMeters).toBe(0);
    expect(DynamicExperimentEvidenceSchema.parse(evidence)).toEqual(evidence);
  });

  it('evaluates windowed telemetry and computes period and conservation', () => {
    const doc = CanonicalWorldDocumentSchema.parse(projectileFixture);
    doc.observables = [
      { id: 'totalMomentum', name: 'Total System Momentum', expression: 'p1 + p2', unit: 'Ns' },
      { id: 'oscillationAngle', name: 'Pendulum Angle', expression: 'sin(t)', unit: 'rad' }
    ];
    const runtime = new WorldRuntime(doc);
    const start = captureExperimentStart(runtime);

    // Create telemetry window over 4.0 seconds (2 full cycles of 2.0s oscillation)
    const history: TelemetryWindow = [];
    for (let i = 0; i < 40; i++) {
      const t = i * 0.1;
      history.push({
        timestampSeconds: t,
        entityPositions: { 'slow-ball': [-6, 5, 0], 'fast-ball': [-6, 5, 0] },
        entityVelocities: { 'slow-ball': [0, 0, 0], 'fast-ball': [0, 0, 0] },
        observableValues: {
          totalMomentum: 6.0 + Math.sin(i) * 0.01, // highly conserved
          oscillationAngle: Math.sin((2 * Math.PI * t) / 2.0) // 2.0s period
        }
      });
    }

    const evidence = captureExperimentEvidence(runtime, start, history);
    expect(evidence.measurements).toBeDefined();
    expect(evidence.measurements!.length).toBeGreaterThanOrEqual(2);

    const momentumMeasurement = evidence.measurements!.find(m => m.observableId === 'totalMomentum');
    expect(momentumMeasurement).toBeDefined();
    expect(momentumMeasurement?.isConserved).toBe(true);
    expect(momentumMeasurement?.meanValue).toBeCloseTo(6.0, 1);

    const angleMeasurement = evidence.measurements!.find(m => m.observableId === 'oscillationAngle');
    expect(angleMeasurement).toBeDefined();
    expect(angleMeasurement?.periodEstimate).toBeDefined();
    expect(angleMeasurement?.periodEstimate).toBeCloseTo(2.0, 1);

    expect(evidence.summary).toContain('Total System Momentum is strictly conserved');
  });

  it('samples live telemetry accurately using sampleTelemetry', () => {
    const doc = CanonicalWorldDocumentSchema.parse(projectileFixture);
    const runtime = new WorldRuntime(doc);

    const sample = sampleTelemetry(runtime, 1.5);
    expect(sample.timestampSeconds).toBe(1.5);
    expect(sample.entityPositions['slow-ball']).toEqual([-6, 5, 0]);
  });
});
