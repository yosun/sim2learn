import { describe, it, expect } from 'vitest';
import { RapierPhysicsAdapter } from './RapierPhysicsAdapter';
import { FrictionMapPhysicsAdapter } from './FrictionMapPhysicsAdapter';
import { CanonicalWorldDocument } from '../../core/document/schema';

const testDoc: CanonicalWorldDocument = {
  schemaVersion: "0.2.0",
  id: "world-adapter-test",
  version: 2.0,
  name: "Adapter Test",
  entities: {
    "box": {
      id: "box",
      name: "Box",
      capabilities: [
        { id: "c1", type: "physics.rigidBody", isStatic: false } as any,
        { id: "c2", type: "physics.collider", shape: { type: "box", sizeMeters: [1, 1, 1] } } as any
      ],
      transform: { position: [0, 5, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
    }
  },
  installedModules: []
};

describe("PhysicsAdapter Self-Healing Interface Contract", () => {
  it("RapierPhysicsAdapter sets and gets full physics state with wakeUp=true", async () => {
    const rapier = new RapierPhysicsAdapter();
    await rapier.initialize();
    rapier.reconcile(testDoc);

    const initialState = rapier.getPhysicsState("box");
    expect(initialState).toBeDefined();
    expect(initialState?.position).toEqual([0, 5, 0]);

    // Set new physics state
    rapier.setPhysicsState("box", {
      position: [10, 2, -5],
      rotation: [0, 0.7071068, 0, 0.7071068],
      linearVelocity: [1, 2, 3],
      angularVelocity: [0, 0.5, 0]
    });

    const updatedState = rapier.getPhysicsState("box");
    expect(updatedState?.position[0]).toBeCloseTo(10);
    expect(updatedState?.position[1]).toBeCloseTo(2);
    expect(updatedState?.position[2]).toBeCloseTo(-5);

    expect(updatedState?.linearVelocity).toEqual([1, 2, 3]);
    expect(updatedState?.angularVelocity[0]).toBeCloseTo(0);
    expect(updatedState?.angularVelocity[1]).toBeCloseTo(0.5);

    // Reset forces
    rapier.resetForces("box");
  });

  it("FrictionMapPhysicsAdapter delegates getPhysicsState, setPhysicsState, resetForces to inner adapter", async () => {
    const baseRapier = new RapierPhysicsAdapter();
    await baseRapier.initialize();
    const frictionAdapter = new FrictionMapPhysicsAdapter(baseRapier);
    frictionAdapter.reconcile(testDoc);

    const state = frictionAdapter.getPhysicsState("box");
    expect(state).toBeDefined();

    frictionAdapter.setPhysicsState("box", {
      position: [1, 1, 1],
      rotation: [0, 0, 0, 1],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0]
    });

    const newState = frictionAdapter.getPhysicsState("box");
    expect(newState?.position).toEqual([1, 1, 1]);

    frictionAdapter.resetForces("box");
  });
});
