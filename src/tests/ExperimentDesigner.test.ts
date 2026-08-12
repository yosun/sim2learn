import { describe, it, expect } from 'vitest';
import { WorldPlanner } from '../core/ai/WorldPlanner';
import { GenerativePipeline } from '../core/ai/GenerativePipeline';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { readArticulatedAssemblyMetadata } from '../core/document/schema';
import { WorldBuilder } from '../core/ai/WorldBuilder';

describe('ExperimentDesigner & Visual Explanatory Primitives Suite', () => {

  it('correctly maps chaos pendulum into perturbation_comparison strategy', async () => {
    const plan = WorldPlanner.parseCompositionalIntent('chaos pendulum');
    
    expect(plan.explanatoryNeed).toBeDefined();
    expect(plan.explanatoryNeed?.evidenceType).toBe('sensitivity_to_initial_conditions');
    
    expect(plan.experimentDesign).toBeDefined();
    const design = plan.experimentDesign!;
    expect(design.strategy).toBe('perturbation_comparison');

    // 2 variants
    expect(design.variants.length).toBe(2);
    expect(design.variants[1].perturbationMagnitude).toBe('small_relative');
    expect(design.variants[1].perturbedParameter).toBe('initial_angle');

    // Data-driven visualizations
    const trailViz = design.visualizations.filter(v => v.type === 'visual.trajectoryTrail');
    expect(trailViz.length).toBe(2);

    const divViz = design.visualizations.find(v => v.type === 'visual.divergenceIndicator');
    expect(divViz).toBeDefined();

    // Derived measurement
    const divMeas = design.measurements.find(m => m.id === 'divergence.distance');
    expect(divMeas).toBeDefined();

    // Normalized success criteria
    expect(design.successCriteria.length).toBeGreaterThanOrEqual(2);
    const initialCrit = design.successCriteria.find(c => c.phase === 'initial');
    const subsequentCrit = design.successCriteria.find(c => c.phase === 'subsequent');

    expect(initialCrit?.condition).toBe('less_than');
    expect(subsequentCrit?.condition).toBe('diverges_substantially');
  });

  it('generates fully working chaos pendulum world in GenerativePipeline', async () => {
    const result = await GenerativePipeline.generateWorld('chaos pendulum');

    if (!result.success) {
      console.log("Pipeline errors:", result.errors);
    }
    expect(result.success).toBe(true);
    expect(result.document).toBeDefined();
    const doc = result.document!;

    // The two-link demo is described by generic assembly metadata rather than
    // prompt-specific entity IDs.
    const entities = Object.values(doc.entities);
    const assemblies = readArticulatedAssemblyMetadata(doc.metadata?.articulatedAssemblies);
    expect(assemblies).toHaveLength(2);
    expect(assemblies[0].linkEntityIds).toHaveLength(2);
    expect(assemblies[0].nodeEntityIds).toHaveLength(2);
    expect(entities.some(entity => entity.id === assemblies[1].anchorEntityId)).toBe(true);

    // Verifies visual trajectory trail capabilities present
    const trailCaps = entities.flatMap(e => e.capabilities).filter(c => c.type === 'visual.trajectoryTrail');
    expect(trailCaps.length).toBeGreaterThanOrEqual(2);
  }, 15000);

  it('keeps both double pendulums coherent while their terminal trajectories diverge', async () => {
    const result = await GenerativePipeline.generateWorld('chaos pendulum');
    expect(result.success).toBe(true);
    const runtime = await WorldRuntime.create(result.document!);
    const physics = runtime.physics!;
    const assemblies = readArticulatedAssemblyMetadata(runtime.document.metadata?.articulatedAssemblies);
    const baseAssembly = assemblies[0];
    const comparisonAssembly = assemblies[1];
    expect(baseAssembly).toBeDefined();
    expect(comparisonAssembly).toBeDefined();

    const distance = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const rotate = (vector: [number, number, number], quaternion: [number, number, number, number]): [number, number, number] => {
      const [vx, vy, vz] = vector;
      const [qx, qy, qz, qw] = quaternion;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      return [
        vx + qw * tx + (qy * tz - qz * ty),
        vy + qw * ty + (qz * tx - qx * tz),
        vz + qw * tz + (qx * ty - qy * tx)
      ];
    };
    const relativeTerminalSeparation = () => {
      const bobA = physics.getTransform(baseAssembly.endEntityId)!.position;
      const pivotA = physics.getTransform(baseAssembly.anchorEntityId)!.position;
      const bobB = physics.getTransform(comparisonAssembly.endEntityId)!.position;
      const pivotB = physics.getTransform(comparisonAssembly.anchorEntityId)!.position;
      return distance(
        [bobA[0] - pivotA[0], bobA[1] - pivotA[1], bobA[2] - pivotA[2]],
        [bobB[0] - pivotB[0], bobB[1] - pivotB[1], bobB[2] - pivotB[2]]
      );
    };
    const jointError = () => {
      let maximum = 0;
      for (const entity of Object.values(runtime.document.entities)) {
        for (const capability of entity.capabilities) {
          if (capability.type !== 'physics.joint') continue;
          const source = physics.getPhysicsState(entity.id)!;
          const target = physics.getPhysicsState(capability.targetEntityId)!;
          const sourceOffset = rotate(capability.localAnchor || [0, 0, 0], source.rotation);
          const targetOffset = rotate(capability.targetAnchor || [0, 0, 0], target.rotation);
          maximum = Math.max(maximum, distance(
            [source.position[0] + sourceOffset[0], source.position[1] + sourceOffset[1], source.position[2] + sourceOffset[2]],
            [target.position[0] + targetOffset[0], target.position[1] + targetOffset[1], target.position[2] + targetOffset[2]]
          ));
        }
      }
      return maximum;
    };

    const initialA = physics.getTransform(baseAssembly.endEntityId)!.position;
    const initialB = physics.getTransform(comparisonAssembly.endEntityId)!.position;
    const initialSeparation = relativeTerminalSeparation();
    let earlyMaximumSeparation = initialSeparation;
    let lateMaximumSeparation = initialSeparation;
    let maxJointError = jointError();
    let maxMotionA = 0;
    let maxMotionB = 0;

    for (let tick = 0; tick < 900; tick++) {
      runtime.step(1 / 60);
      const separation = relativeTerminalSeparation();
      if (tick < 15) earlyMaximumSeparation = Math.max(earlyMaximumSeparation, separation);
      if (tick >= 15) lateMaximumSeparation = Math.max(lateMaximumSeparation, separation);
      if (tick % 15 === 0) maxJointError = Math.max(maxJointError, jointError());
      maxMotionA = Math.max(maxMotionA, distance(initialA, physics.getTransform(baseAssembly.endEntityId)!.position));
      maxMotionB = Math.max(maxMotionB, distance(initialB, physics.getTransform(comparisonAssembly.endEntityId)!.position));
    }

    const trailA = runtime.document.entities[baseAssembly.endEntityId].capabilities.find(capability => capability.type === 'visual.trajectoryTrail');
    const trailB = runtime.document.entities[comparisonAssembly.endEntityId].capabilities.find(capability => capability.type === 'visual.trajectoryTrail');
    expect(trailA?.type).toBe('visual.trajectoryTrail');
    expect(trailB?.type).toBe('visual.trajectoryTrail');
    const historyA = runtime.getTrajectoryHistory(baseAssembly.endEntityId, trailA!.id);
    const historyB = runtime.getTrajectoryHistory(comparisonAssembly.endEntityId, trailB!.id);

    console.log({ initialSeparation, earlyMaximumSeparation, lateMaximumSeparation, maxJointError, maxMotionA, maxMotionB, historyA: historyA.length, historyB: historyB.length });
    expect(initialSeparation).toBeLessThan(0.05);
    expect(earlyMaximumSeparation).toBeLessThan(1.0); // remains within one quarter of the 3.8 m assembly length
    expect(maxMotionA).toBeGreaterThan(0.5);
    expect(maxMotionB).toBeGreaterThan(0.5);
    expect(lateMaximumSeparation).toBeGreaterThan(Math.max(0.3, initialSeparation * 8));
    expect(lateMaximumSeparation).toBeGreaterThan(earlyMaximumSeparation * 2);
    expect(maxJointError).toBeLessThan(0.08);
    expect(historyA.length).toBeGreaterThan(30);
    expect(historyB.length).toBeGreaterThan(30);

    // Replay must reconstruct the joints, poses, and empty trail buffers rather
    // than leaving the newly-created Rapier world disconnected.
    physics.reset();
    physics.reconcile(runtime.document);
    runtime.resetVisualizationHistory();
    expect(relativeTerminalSeparation()).toBeCloseTo(initialSeparation, 3);
    expect(runtime.getTrajectoryHistory(baseAssembly.endEntityId, trailA!.id)).toHaveLength(0);
    for (let tick = 0; tick < 120; tick++) runtime.step(1 / 60);
    expect(jointError()).toBeLessThan(0.08);
    expect(distance(initialA, physics.getTransform(baseAssembly.endEntityId)!.position)).toBeGreaterThan(0.5);

    physics.dispose();
  }, 30000);

  it.each([
    ['single pendulum', 1, 'joint', 'revolute'],
    ['triple pendulum', 3, 'joint', 'revolute'],
    ['three-link robot arm', 3, 'joint', 'revolute'],
    ['linked hanging chain', 5, 'joint', 'spherical'],
    ['spring-linked articulated body', 3, 'spring', undefined]
  ] as const)(
    'realizes %s through the generic serial assembly compiler',
    (prompt, expectedSegments, expectedConnection, expectedJointType) => {
      const plan = WorldPlanner.parseCompositionalIntent(prompt);
      const assembly = plan.articulatedAssemblies?.[0];
      expect(assembly).toBeDefined();
      expect(assembly?.segmentCount).toBe(expectedSegments);
      expect(assembly?.connection.type).toBe(expectedConnection);
      expect(plan.experimentDesign?.variants).toHaveLength(1);
      if (assembly?.connection.type === 'joint') {
        expect(assembly.connection.jointType).toBe(expectedJointType);
      }

      const members = plan.entities.filter(entity => entity.articulation?.assemblyId === assembly?.id);
      expect(members.filter(entity => entity.articulation?.part === 'anchor')).toHaveLength(1);
      expect(members.filter(entity => entity.articulation?.part === 'link')).toHaveLength(expectedSegments);
      expect(members.filter(entity => entity.articulation?.part === 'node')).toHaveLength(expectedSegments);

      const connectorRelationships = plan.relationships.filter(relationship =>
        relationship.sourceEntityId.includes('-link-') && relationship.type === expectedConnection
      );
      expect(connectorRelationships).toHaveLength(expectedSegments);

      const { document } = WorldBuilder.buildWorldFromPlan(plan);
      const builtAssemblies = readArticulatedAssemblyMetadata(document.metadata?.articulatedAssemblies);
      expect(builtAssemblies).toHaveLength(1);
      expect(builtAssemblies[0].linkEntityIds).toHaveLength(expectedSegments);
      expect(document.entities[builtAssemblies[0].anchorEntityId]).toBeDefined();
      expect(document.entities[builtAssemblies[0].endEntityId]).toBeDefined();
    }
  );

  it('cross-domain test: frequency response / resonance', async () => {
    const plan = WorldPlanner.parseCompositionalIntent('show me resonance with a driven oscillator');
    
    expect(plan.explanatoryNeed?.evidenceType).toBe('frequency_response');
    expect(plan.experimentDesign?.strategy).toBe('parameter_sweep');
  });

  it('cross-domain test: threshold transition / escape velocity', async () => {
    const plan = WorldPlanner.parseCompositionalIntent('why is there an escape velocity threshold');
    
    expect(plan.explanatoryNeed?.evidenceType).toBe('threshold_transition');
    expect(plan.experimentDesign?.strategy).toBe('threshold_comparison');
  });

  it('cross-domain test: conservation of momentum', async () => {
    const plan = WorldPlanner.parseCompositionalIntent('demonstrate conservation of momentum in collisions');
    
    expect(plan.explanatoryNeed?.evidenceType).toBe('conservation');
    expect(plan.experimentDesign?.strategy).toBe('conservation_tracking');
  });

});
