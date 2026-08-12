import { describe, it, expect } from 'vitest';
import { WorldRuntime } from './WorldRuntime';
import { CanonicalWorldDocument } from '../document/schema';
import { EntityPhysicsState, PhysicsAdapter } from '../../adapters/physics/PhysicsAdapter';

function createMultiEntityMockPhysicsAdapter(initialStates: Record<string, EntityPhysicsState>): PhysicsAdapter & { states: Record<string, EntityPhysicsState>; resetCount: number } {
  return {
    states: { ...initialStates },
    resetCount: 0,
    async initialize() {},
    reconcile() {},
    step() {},
    getTransform(entityId: string) {
      const state = this.states[entityId];
      if (!state) return undefined;
      return {
        position: state.position,
        rotation: state.rotation
      };
    },
    getVelocity(entityId: string) {
      return this.states[entityId]?.linearVelocity;
    },
    getPhysicsState(entityId: string) {
      const s = this.states[entityId];
      if (!s) return undefined;
      return {
        position: [...s.position],
        rotation: [...s.rotation],
        linearVelocity: [...s.linearVelocity],
        angularVelocity: [...s.angularVelocity]
      };
    },
    setPhysicsState(entityId: string, newState: EntityPhysicsState) {
      if (this.states[entityId]) {
        this.states[entityId] = {
          position: [...newState.position],
          rotation: [...newState.rotation],
          linearVelocity: [...newState.linearVelocity],
          angularVelocity: [...newState.angularVelocity]
        };
      }
    },
    resetForces(_entityId: string) {
      this.resetCount++;
    },
    applyCommand() {},
    reset() {},
    dispose() {}
  };
}

const multiEntityDoc: CanonicalWorldDocument = {
  schemaVersion: "0.2.0",
  id: "world-multientity-test",
  version: 2.0,
  name: "Multi-Entity Test World",
  entities: {
    "skateboard-1": {
      id: "skateboard-1",
      name: "Skateboard",
      capabilities: [
        { id: "cap-1", type: "physics.rigidBody", isStatic: false } as any
      ],
      transform: { position: [0, 1, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
    },
    "cart-1": {
      id: "cart-1",
      name: "Cart",
      capabilities: [
        { id: "cap-2", type: "physics.rigidBody", isStatic: false } as any
      ],
      transform: { position: [5, 0, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
    },
    "marker-flag": {
      id: "marker-flag",
      name: "Marker Flag",
      capabilities: [
        { id: "cap-3", type: "visual.mesh", shape: { type: "box", sizeMeters: [1, 1, 1] } } as any
      ],
      transform: { position: [10, 0, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
    }
  },
  installedModules: []
};

describe("WorldRuntime Dynamic Multi-Entity Sync & Rollback Parity", () => {
  it("synchronizes observables across all active dynamic physics entities", () => {
    const runtime = new WorldRuntime(multiEntityDoc);
    const mockAdapter = createMultiEntityMockPhysicsAdapter({
      "skateboard-1": { position: [0.5, 1.0, 0], rotation: [0, 0, 0, 1], linearVelocity: [2, 0, 0], angularVelocity: [0, 0, 0] },
      "cart-1": { position: [5.2, 0.1, -1], rotation: [0, 0, 0, 1], linearVelocity: [1, 0.5, 0], angularVelocity: [0, 0, 0] }
    });
    runtime.setPhysicsAdapter(mockAdapter);

    runtime.step(1 / 60);

    // Both skateboard-1 and cart-1 should have position and velocity observables dynamically registered and updated!
    expect(runtime.observables.get("skateboard-1.position")).toEqual([0.5, 1.0, 0]);
    expect(runtime.observables.get("skateboard-1.velocity")).toEqual([2, 0, 0]);

    expect(runtime.observables.get("cart-1.position")).toEqual([5.2, 0.1, -1]);
    expect(runtime.observables.get("cart-1.velocity")).toEqual([1, 0.5, 0]);

    // marker-flag has no physics capability, so no position/velocity observable should be created for it
    expect(() => runtime.observables.get("marker-flag.position")).toThrow();
  });

  it("restores spatial snapshot parity across all dynamic entities simultaneously upon rollback", () => {
    const runtime = new WorldRuntime(multiEntityDoc);
    const mockAdapter = createMultiEntityMockPhysicsAdapter({
      "skateboard-1": { position: [0, 1, 0], rotation: [0, 0, 0, 1], linearVelocity: [1, 0, 0], angularVelocity: [0, 0, 0] },
      "cart-1": { position: [5, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0.5, 0, 0], angularVelocity: [0, 0, 0] }
    });
    runtime.setPhysicsAdapter(mockAdapter);

    // Step 1: Valid step captures snapshot S0 for both entities
    runtime.step(1 / 60);

    // Step 2: cart-1 experiences NaN corruption
    mockAdapter.states["cart-1"].linearVelocity = [NaN, 0, 0];
    runtime.step(1 / 60);

    // Both entities must roll back to S0!
    expect(mockAdapter.states["skateboard-1"].position).toEqual([0, 1, 0]);
    expect(mockAdapter.states["cart-1"].position).toEqual([5, 0, 0]);
    expect(runtime.observables.get("cart-1.velocity")).toEqual([0.5, 0, 0]);
  });
});
