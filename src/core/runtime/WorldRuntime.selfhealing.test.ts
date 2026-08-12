import { describe, it, expect } from 'vitest';
import { WorldRuntime, isValidVector3, isValidQuaternion } from './WorldRuntime';
import { CanonicalWorldDocument } from '../document/schema';
import { EntityPhysicsState, PhysicsAdapter } from '../../adapters/physics/PhysicsAdapter';

function createMockPhysicsAdapter(initialState: EntityPhysicsState): PhysicsAdapter & { state: EntityPhysicsState; forceResetCount: number } {
  return {
    state: { ...initialState },
    forceResetCount: 0,
    async initialize() {},
    reconcile() {},
    step() {},
    getTransform(_entityId: string) {
      return {
        position: this.state.position,
        rotation: this.state.rotation
      };
    },
    getVelocity(_entityId: string) {
      return this.state.linearVelocity;
    },
    getPhysicsState(_entityId: string) {
      return { ...this.state };
    },
    setPhysicsState(_entityId: string, newState: EntityPhysicsState) {
      this.state = {
        position: [...newState.position],
        rotation: [...newState.rotation],
        linearVelocity: [...newState.linearVelocity],
        angularVelocity: [...newState.angularVelocity]
      };
    },
    resetForces(_entityId: string) {
      this.forceResetCount++;
    },
    applyCommand() {},
    reset() {},
    dispose() {}
  };
}

const mockDocument: CanonicalWorldDocument = {
  schemaVersion: "0.2.0",
  id: "world-selfhealing-test",
  version: 2.0,
  name: "Self-Healing Test World",
  entities: {
    "test-box": {
      id: "test-box",
      name: "Test Box",
      capabilities: [
        {
          id: "rb-1",
          type: "physics.rigidBody",
          isStatic: false
        }
      ],
      transform: {
        position: [0, 1, 0],
        rotation: { type: "quaternion", value: [0, 0, 0, 1] }
      }
    }
  },
  installedModules: []
};

describe("WorldRuntime Self-Healing Safeguards", () => {
  it("validates vector3 and quaternion sanity helpers correctly", () => {
    expect(isValidVector3([0, 1, 2])).toBe(true);
    expect(isValidVector3([NaN, 1, 2])).toBe(false);
    expect(isValidVector3([Infinity, 1, 2])).toBe(false);
    expect(isValidVector3(null as any)).toBe(false);

    expect(isValidQuaternion([0, 0, 0, 1])).toBe(true);
    expect(isValidQuaternion([0, 0, 0, 0])).toBe(false); // Degenerate zero quaternion
    expect(isValidQuaternion([NaN, 0, 0, 1])).toBe(false);
  });

  it("recovers from 1-frame NaN position corruption via rollback", () => {
    const runtime = new WorldRuntime(mockDocument);
    const initialPhysicsState: EntityPhysicsState = {
      position: [0, 1, 0],
      rotation: [0, 0, 0, 1],
      linearVelocity: [1, 0, 0],
      angularVelocity: [0, 0, 0]
    };
    const mockAdapter = createMockPhysicsAdapter(initialPhysicsState);
    runtime.setPhysicsAdapter(mockAdapter);

    // Frame 1: Valid step, captures snapshot p0 = [0, 1, 0]
    runtime.step(1 / 60);
    expect(runtime.isSafeguardTripped).toBe(false);
    expect(runtime.getConsecutiveRollbacks()).toBe(0);

    // Frame 2: Inject NaN into position to simulate WASM explosion
    mockAdapter.state.position = [NaN, 1, 0];
    runtime.step(1 / 60);

    // Should detect corruption, execute rollback 1, reset forces, and retain valid snapshot state
    expect(runtime.isSafeguardTripped).toBe(false);
    expect(runtime.getConsecutiveRollbacks()).toBe(1);
    expect(mockAdapter.forceResetCount).toBeGreaterThan(0);
    expect(mockAdapter.state.position).toEqual([0, 1, 0]);
    expect(runtime.observables.get("test-box.position")).toEqual([0, 1, 0]);
  });

  it("recovers from Infinity velocity and degenerate quaternion corruption", () => {
    const runtime = new WorldRuntime(mockDocument);
    const initialPhysicsState: EntityPhysicsState = {
      position: [0, 5, 0],
      rotation: [0, 0, 0, 1],
      linearVelocity: [0, -2, 0],
      angularVelocity: [0, 0, 0]
    };
    const mockAdapter = createMockPhysicsAdapter(initialPhysicsState);
    runtime.setPhysicsAdapter(mockAdapter);

    runtime.step(1 / 60); // Frame 1 valid

    // Inject Infinity into velocity
    mockAdapter.state.linearVelocity = [Infinity, 0, 0];
    runtime.step(1 / 60);

    expect(runtime.getConsecutiveRollbacks()).toBe(1);
    expect(mockAdapter.state.linearVelocity).toEqual([0, -2, 0]);

    // Inject degenerate quaternion [0, 0, 0, 0]
    mockAdapter.state.rotation = [0, 0, 0, 0];
    runtime.step(1 / 60);

    expect(runtime.getConsecutiveRollbacks()).toBe(2);
    expect(mockAdapter.state.rotation).toEqual([0, 0, 0, 1]);
  });

  it("resets consecutive rollbacks counter upon a successful valid step", () => {
    const runtime = new WorldRuntime(mockDocument);
    const initialPhysicsState: EntityPhysicsState = {
      position: [0, 1, 0],
      rotation: [0, 0, 0, 1],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0]
    };
    const mockAdapter = createMockPhysicsAdapter(initialPhysicsState);
    runtime.setPhysicsAdapter(mockAdapter);

    runtime.step(1 / 60); // Step 1 valid

    // Step 2: Corrupted -> Rollback 1
    mockAdapter.state.position = [NaN, 0, 0];
    runtime.step(1 / 60);
    expect(runtime.getConsecutiveRollbacks()).toBe(1);

    // Step 3: Valid state -> Reset rollbacks to 0
    mockAdapter.state.position = [0, 1.1, 0];
    runtime.step(1 / 60);
    expect(runtime.getConsecutiveRollbacks()).toBe(0);
    expect(runtime.isSafeguardTripped).toBe(false);
  });

  it("trips safeguard after 3 consecutive rollbacks and halts runtime cleanly", () => {
    const runtime = new WorldRuntime(mockDocument);
    const initialPhysicsState: EntityPhysicsState = {
      position: [0, 1, 0],
      rotation: [0, 0, 0, 1],
      linearVelocity: [2, 0, 0],
      angularVelocity: [0, 0, 0]
    };
    const mockAdapter = createMockPhysicsAdapter(initialPhysicsState);
    runtime.setPhysicsAdapter(mockAdapter);

    runtime.start();
    expect(runtime.isRunning).toBe(true);

    runtime.step(1 / 60); // Initial valid step

    // Corrupted step 1
    mockAdapter.state.position = [NaN, 0, 0];
    runtime.step(1 / 60);
    expect(runtime.getConsecutiveRollbacks()).toBe(1);

    // Corrupted step 2
    mockAdapter.state.position = [NaN, 0, 0];
    runtime.step(1 / 60);
    expect(runtime.getConsecutiveRollbacks()).toBe(2);

    // Corrupted step 3 -> Safeguard Tripped!
    mockAdapter.state.position = [NaN, 0, 0];
    runtime.step(1 / 60);

    expect(runtime.isSafeguardTripped).toBe(true);
    expect(runtime.isRunning).toBe(false);
    expect(runtime.safeguardError).toContain("Self-Healing Engine: Physics suspended after 3 consecutive rollbacks");
    expect(mockAdapter.state.linearVelocity).toEqual([0, 0, 0]);
    expect(mockAdapter.state.angularVelocity).toEqual([0, 0, 0]);
    expect(runtime.document.name).toBe("Self-Healing Test World"); // Document preserved!
  });
});
