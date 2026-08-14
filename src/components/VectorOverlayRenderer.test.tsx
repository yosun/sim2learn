import { describe, it, expect } from 'vitest';
import { computeDisplayLength, computeVectorDescriptors, areDescriptorsEqual } from './VectorOverlayRenderer';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { CanonicalWorldDocument } from '../core/document/schema';
import { EntityPhysicsState } from '../adapters/physics/PhysicsAdapter';

const vectorTestDoc: CanonicalWorldDocument = {
  schemaVersion: "0.2.0",
  id: "world-vector-test",
  version: 2,
  name: "Vector Test World",
  entities: {
    "box-1": {
      id: "box-1",
      name: "Box 1",
      capabilities: [
        { id: "cap-1", type: "physics.rigidBody", isStatic: false } as any,
        { id: "cap-2", type: "hasMass" } as any,
        {
          id: "cap-3",
          type: "physics.thruster",
          localOffset: [0, 0, -1],
          localDirection: [0, 0, 1],
          forceNewtons: 50.0
        } as any
      ],
      transform: {
        position: [0, 2, 0],
        rotation: { type: "quaternion", value: [0, 0.7071068, 0, 0.7071068] } // 90 degree yaw
      }
    },
    "box-2": {
      id: "box-2",
      name: "Box 2",
      capabilities: [
        { id: "cap-4", type: "physics.rigidBody", isStatic: false } as any,
        {
          id: "cap-5",
          type: "physics.spring",
          targetEntityId: "box-1",
          restLengthMeters: 1.0,
          stiffness: 100
        } as any
      ],
      transform: {
        position: [0, 5, 0],
        rotation: { type: "quaternion", value: [0, 0, 0, 1] }
      }
    }
  },
  installedModules: [{
    installationId: 'inst-box-1-velocity',
    moduleId: 'lens.velocityVector',
    moduleVersion: '1.0.0',
    bindings: { target: 'box-1' },
    configuration: {},
    installedAtRevision: 0,
    owns: { observables: [], presentations: [], interactions: [], challenges: [] }
  }]
};

describe("3D Vector Overlay Math & Descriptor Calculations", () => {
  it("calculates logarithmic display length with min (0.4m) and max (3.5m) bounds", () => {
    // Below threshold (1e-4) returns 0.4
    expect(computeDisplayLength(0.00001)).toBe(0.4);

    // 1 N force
    const len1 = computeDisplayLength(1.0);
    expect(len1).toBeGreaterThan(0.4);
    expect(len1).toBeLessThan(1.0);

    // 100 N force
    const len100 = computeDisplayLength(100.0);
    expect(len100).toBeGreaterThan(2.0);
    expect(len100).toBeLessThan(3.5);

    // Extreme force (10000 N) clamped to 3.5m max
    expect(computeDisplayLength(10000.0)).toBe(3.5);
  });

  it("computes velocity vector descriptor accurately", () => {
    const runtime = new WorldRuntime(vectorTestDoc);
    const mockState: EntityPhysicsState = {
      position: [0, 2, 0],
      rotation: [0, 0, 0, 1],
      linearVelocity: [3, 4, 0],
      angularVelocity: [0, 0, 0]
    };
    
    runtime.setPhysicsAdapter({
      async initialize() {},
      reconcile() {},
      step() {},
      getTransform() { return { position: [0, 2, 0], rotation: [0, 0, 0, 1] }; },
      getVelocity() { return [3, 4, 0]; },
      getPhysicsState() { return mockState; },
      setPhysicsState() {},
      resetForces() {},
      applyCommand() {},
      reset() {},
      dispose() {}
    });

    const descriptors = computeVectorDescriptors(runtime);
    const velDesc = descriptors.find(d => d.entityId === 'box-1' && d.category === 'velocity');

    expect(velDesc).toBeDefined();
    expect(velDesc?.rawMagnitude).toBe(5.0); // sqrt(3^2 + 4^2) = 5
    expect(velDesc?.direction.x).toBeCloseTo(0.6);
    expect(velDesc?.direction.y).toBeCloseTo(0.8);
    expect(velDesc?.direction.z).toBeCloseTo(0.0);
    expect(velDesc?.color).toBe('#00f0ff');
    expect(velDesc?.unit).toBe('m/s');
  });

  it("keeps velocity presentation scoped to the installed lens binding", () => {
    const runtime = new WorldRuntime({ ...vectorTestDoc, installedModules: [] });
    runtime.setPhysicsAdapter({
      async initialize() {},
      reconcile() {},
      step() {},
      getTransform() { return { position: [0, 2, 0], rotation: [0, 0, 0, 1] }; },
      getVelocity() { return [3, 4, 0]; },
      getPhysicsState() { return { position: [0, 2, 0], rotation: [0, 0, 0, 1], linearVelocity: [3, 4, 0], angularVelocity: [0, 0, 0] }; },
      setPhysicsState() {},
      resetForces() {},
      applyCommand() {},
      reset() {},
      dispose() {}
    });

    expect(computeVectorDescriptors(runtime).some(descriptor => descriptor.category === 'velocity')).toBe(false);
  });

  it("transforms thruster local attachment and local direction into world space via quaternion", () => {
    const runtime = new WorldRuntime(vectorTestDoc);
    const mockState: EntityPhysicsState = {
      position: [0, 2, 0],
      rotation: [0, 0.7071068, 0, 0.7071068], // 90 deg rotation around Y
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0]
    };

    runtime.setPhysicsAdapter({
      async initialize() {},
      reconcile() {},
      step() {},
      getTransform() { return { position: [0, 2, 0], rotation: [0, 0.7071068, 0, 0.7071068] }; },
      getVelocity() { return [0, 0, 0]; },
      getPhysicsState() { return mockState; },
      setPhysicsState() {},
      resetForces() {},
      applyCommand() {},
      reset() {},
      dispose() {}
    });

    const descriptors = computeVectorDescriptors(runtime);
    const thrustDesc = descriptors.find(d => d.entityId === 'box-1' && d.category === 'applied_force');

    expect(thrustDesc).toBeDefined();
    expect(thrustDesc?.rawMagnitude).toBe(50.0);
    expect(thrustDesc?.color).toBe('#ff4500');

    // Local offset [0, 0, -1] rotated by 90 deg Y axis is [-1, 0, 0]. Plus position [0, 2, 0] => [-1, 2, 0]
    expect(thrustDesc?.origin.x).toBeCloseTo(-1.0, 4);
    expect(thrustDesc?.origin.y).toBeCloseTo(2.0, 4);
    expect(thrustDesc?.origin.z).toBeCloseTo(0.0, 4);

    // Local direction [0, 0, 1] rotated 90 deg Y axis is [1, 0, 0]
    expect(thrustDesc?.direction.x).toBeCloseTo(1.0, 4);
    expect(thrustDesc?.direction.y).toBeCloseTo(0.0, 4);
    expect(thrustDesc?.direction.z).toBeCloseTo(0.0, 4);
  });

  it("calculates Hooke's Law spring force vector correctly between entities", () => {
    const runtime = new WorldRuntime(vectorTestDoc);
    // box-1 at [0, 2, 0], box-2 at [0, 5, 0]. Distance = 3.0m. Rest length = 1.0m. k = 100.
    // Force = 100 * (3 - 1) = 200 N.

    runtime.setPhysicsAdapter({
      async initialize() {},
      reconcile() {},
      step() {},
      getTransform(id: string) {
        if (id === 'box-1') return { position: [0, 2, 0], rotation: [0, 0, 0, 1] };
        if (id === 'box-2') return { position: [0, 5, 0], rotation: [0, 0, 0, 1] };
        return undefined;
      },
      getVelocity() { return [0, 0, 0]; },
      getPhysicsState(id: string) {
        const pos = id === 'box-1' ? [0, 2, 0] : [0, 5, 0];
        return { position: pos as any, rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] };
      },
      setPhysicsState() {},
      resetForces() {},
      applyCommand() {},
      reset() {},
      dispose() {}
    });

    const descriptors = computeVectorDescriptors(runtime);
    const springDesc = descriptors.find(d => d.entityId === 'box-2' && d.category === 'spring_force');

    expect(springDesc).toBeDefined();
    expect(springDesc?.rawMagnitude).toBe(200.0);
    expect(springDesc?.color).toBe('#32cd32');
    expect(springDesc?.unit).toBe('N');
  });

  it("prevents state thrashing by correctly assessing descriptor equality in areDescriptorsEqual", () => {
    const runtime = new WorldRuntime(vectorTestDoc);
    const desc1 = computeVectorDescriptors(runtime);
    const desc2 = computeVectorDescriptors(runtime);

    expect(areDescriptorsEqual(desc1, desc2)).toBe(true);

    if (desc2.length > 0) {
      const desc2Modified = JSON.parse(JSON.stringify(desc2));
      desc2Modified[0].rawMagnitude += 5.0;
      expect(areDescriptorsEqual(desc1, desc2Modified)).toBe(false);
    }
  });
});
