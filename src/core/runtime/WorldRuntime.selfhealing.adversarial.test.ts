import { describe, it, expect } from 'vitest';
import { WorldRuntime, SelfHealingEvent } from './WorldRuntime';
import { CanonicalWorldDocument } from '../document/schema';
import { EntityPhysicsState, PhysicsAdapter } from '../../adapters/physics/PhysicsAdapter';
import { RapierPhysicsAdapter } from '../../adapters/physics/RapierPhysicsAdapter';
import { FrictionMapPhysicsAdapter } from '../../adapters/physics/FrictionMapPhysicsAdapter';

// Multi-entity mock adapter generator
function createMultiEntityMockAdapter(initialStates: Record<string, EntityPhysicsState>): PhysicsAdapter & {
  states: Record<string, EntityPhysicsState>;
  resetForceCounts: Record<string, number>;
} {
  const statesCopy: Record<string, EntityPhysicsState> = {};
  const resetForceCounts: Record<string, number> = {};

  for (const [id, s] of Object.entries(initialStates)) {
    statesCopy[id] = {
      position: [...s.position],
      rotation: [...s.rotation],
      linearVelocity: [...s.linearVelocity],
      angularVelocity: [...s.angularVelocity]
    };
    resetForceCounts[id] = 0;
  }

  return {
    states: statesCopy,
    resetForceCounts,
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
    resetForces(entityId: string) {
      if (this.resetForceCounts[entityId] !== undefined) {
        this.resetForceCounts[entityId]++;
      } else {
        this.resetForceCounts[entityId] = 1;
      }
    },
    applyCommand() {},
    reset() {},
    dispose() {}
  };
}

// 5-Entity Document helper
function createFiveEntityDocument(): CanonicalWorldDocument {
  return {
    schemaVersion: "0.2.0",
    id: "world-5-entities",
    version: 2.0,
    name: "5-Entity Stress Test World",
    entities: {
      "entity-1": {
        id: "entity-1",
        name: "Entity One",
        capabilities: [{ id: "c1", type: "physics.rigidBody", isStatic: false } as any],
        transform: { position: [1, 1, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
      },
      "entity-2": {
        id: "entity-2",
        name: "Entity Two",
        capabilities: [{ id: "c2", type: "physics.rigidBody", isStatic: false } as any],
        transform: { position: [2, 2, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
      },
      "entity-3": {
        id: "entity-3",
        name: "Entity Three",
        capabilities: [{ id: "c3", type: "physics.rigidBody", isStatic: false } as any],
        transform: { position: [3, 3, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
      },
      "entity-4": {
        id: "entity-4",
        name: "Entity Four",
        capabilities: [{ id: "c4", type: "physics.rigidBody", isStatic: false } as any],
        transform: { position: [4, 4, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
      },
      "entity-5": {
        id: "entity-5",
        name: "Entity Five",
        capabilities: [{ id: "c5", type: "physics.rigidBody", isStatic: false } as any],
        transform: { position: [5, 5, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
      }
    },
    installedModules: []
  };
}

describe("Milestone 2 Self-Healing Engine Adversarial Stress Tests", () => {
  describe("Challenge 1: Synthetic Numerical Corruption Injection", () => {
    const singleEntityDoc: CanonicalWorldDocument = {
      schemaVersion: "0.2.0",
      id: "world-single-corruption",
      version: 2.0,
      name: "Single Entity Corruption Test",
      entities: {
        "box-1": {
          id: "box-1",
          name: "Box 1",
          capabilities: [{ id: "c1", type: "physics.rigidBody", isStatic: false } as any],
          transform: { position: [0, 2, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
        }
      },
      installedModules: []
    };

    const initialValidState: EntityPhysicsState = {
      position: [0, 2, 0],
      rotation: [0, 0, 0, 1],
      linearVelocity: [1, -0.5, 0],
      angularVelocity: [0, 0.1, 0]
    };

    // Test matrix of corrupted properties and invalid values
    const corruptions: Array<{
      name: string;
      corruptState: (state: EntityPhysicsState) => void;
      expectedProperty: "position" | "velocity" | "rotation" | "angularVelocity";
    }> = [
      // Position corruptions
      {
        name: "NaN in position x-component",
        corruptState: (s) => (s.position = [NaN, 2, 0]),
        expectedProperty: "position"
      },
      {
        name: "+Infinity in position y-component",
        corruptState: (s) => (s.position = [0, Infinity, 0]),
        expectedProperty: "position"
      },
      {
        name: "-Infinity in position z-component",
        corruptState: (s) => (s.position = [0, 2, -Infinity]),
        expectedProperty: "position"
      },

      // Linear velocity corruptions
      {
        name: "NaN in linear velocity",
        corruptState: (s) => (s.linearVelocity = [NaN, 0, 0]),
        expectedProperty: "velocity"
      },
      {
        name: "+Infinity in linear velocity",
        corruptState: (s) => (s.linearVelocity = [0, Infinity, 0]),
        expectedProperty: "velocity"
      },
      {
        name: "-Infinity in linear velocity",
        corruptState: (s) => (s.linearVelocity = [0, 0, -Infinity]),
        expectedProperty: "velocity"
      },

      // Angular velocity corruptions
      {
        name: "NaN in angular velocity",
        corruptState: (s) => (s.angularVelocity = [0, NaN, 0]),
        expectedProperty: "angularVelocity"
      },
      {
        name: "+Infinity in angular velocity",
        corruptState: (s) => (s.angularVelocity = [Infinity, 0, 0]),
        expectedProperty: "angularVelocity"
      },
      {
        name: "-Infinity in angular velocity",
        corruptState: (s) => (s.angularVelocity = [0, 0, -Infinity]),
        expectedProperty: "angularVelocity"
      },

      // Quaternion corruptions
      {
        name: "NaN quaternion [NaN, NaN, NaN, NaN]",
        corruptState: (s) => (s.rotation = [NaN, NaN, NaN, NaN]),
        expectedProperty: "rotation"
      },
      {
        name: "Zero-magnitude quaternion [0, 0, 0, 0]",
        corruptState: (s) => (s.rotation = [0, 0, 0, 0]),
        expectedProperty: "rotation"
      },
      {
        name: "+Infinity quaternion [1, Infinity, 0, 0]",
        corruptState: (s) => (s.rotation = [1, Infinity, 0, 0]),
        expectedProperty: "rotation"
      },
      {
        name: "-Infinity quaternion [0, 0, -Infinity, 1]",
        corruptState: (s) => (s.rotation = [0, 0, -Infinity, 1]),
        expectedProperty: "rotation"
      }
    ];

    corruptions.forEach(({ name, corruptState, expectedProperty }) => {
      it(`detects and recovers from ${name}`, () => {
        const runtime = new WorldRuntime(singleEntityDoc);
        const mockAdapter = createMultiEntityMockAdapter({ "box-1": initialValidState });
        runtime.setPhysicsAdapter(mockAdapter);

        // Record emitted rollback events
        const rollbackEvents: SelfHealingEvent[] = [];
        runtime.on("rollback", (e) => rollbackEvents.push(e));

        // Step 1: Valid initial step to capture baseline snapshot S0
        runtime.step(1 / 60);
        expect(runtime.isSafeguardTripped).toBe(false);
        expect(runtime.getConsecutiveRollbacks()).toBe(0);

        // Step 2: Inject corruption into mock state
        corruptState(mockAdapter.states["box-1"]);

        // Step frame with corruption
        runtime.step(1 / 60);

        // Verify detection and rollback execution
        expect(rollbackEvents.length).toBe(1);
        expect(rollbackEvents[0].entityId).toBe("box-1");
        expect(rollbackEvents[0].corruptedProperty).toBe(expectedProperty);
        expect(rollbackEvents[0].reason).toBeTruthy();

        expect(runtime.getConsecutiveRollbacks()).toBe(1);
        expect(runtime.isSafeguardTripped).toBe(false);

        // Verify physics state restored to initial valid snapshot state
        expect(mockAdapter.states["box-1"].position).toEqual([0, 2, 0]);
        expect(mockAdapter.states["box-1"].rotation).toEqual([0, 0, 0, 1]);
        expect(mockAdapter.states["box-1"].linearVelocity).toEqual([1, -0.5, 0]);
        expect(mockAdapter.states["box-1"].angularVelocity).toEqual([0, 0.1, 0]);

        // Verify forces reset
        expect(mockAdapter.resetForceCounts["box-1"]).toBeGreaterThan(0);

        // Verify observables restored
        expect(runtime.observables.get("box-1.position")).toEqual([0, 2, 0]);
        expect(runtime.observables.get("box-1.velocity")).toEqual([1, -0.5, 0]);
      });
    });
  });

  describe("Challenge 2: Multi-Entity Atomic Rollback (1 out of 5 entities corrupts)", () => {
    it("reverts ALL 5 entities to pre-step valid snapshot when entity-3 suffers position corruption", () => {
      const doc = createFiveEntityDocument();
      const initialStates: Record<string, EntityPhysicsState> = {
        "entity-1": { position: [1, 1, 0], rotation: [0, 0, 0, 1], linearVelocity: [1, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-2": { position: [2, 2, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 2, 0], angularVelocity: [0, 0, 0] },
        "entity-3": { position: [3, 3, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 3], angularVelocity: [0, 0, 0] },
        "entity-4": { position: [4, 4, 0], rotation: [0, 0, 0, 1], linearVelocity: [4, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-5": { position: [5, 5, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 5, 0], angularVelocity: [0, 0, 0] }
      };

      const mockAdapter = createMultiEntityMockAdapter(initialStates);
      const runtime = new WorldRuntime(doc);
      runtime.setPhysicsAdapter(mockAdapter);

      const rollbackEvents: SelfHealingEvent[] = [];
      runtime.on("rollback", (e) => rollbackEvents.push(e));

      // Step 1: Valid step to capture snapshot S0 for all 5 entities
      runtime.step(1 / 60);

      // Simulate movement on entity 1 & 2 before corruption frame if step was running
      // Now inject NaN into entity-3 position
      mockAdapter.states["entity-3"].position = [NaN, 3, 0];

      // Step 2: Step physics where entity-3 is corrupted
      runtime.step(1 / 60);

      // Rollback should trigger on entity-3
      expect(rollbackEvents.length).toBe(1);
      expect(rollbackEvents[0].entityId).toBe("entity-3");

      // Verify atomic rollback across ALL 5 entities
      expect(mockAdapter.states["entity-1"].position).toEqual([1, 1, 0]);
      expect(mockAdapter.states["entity-2"].position).toEqual([2, 2, 0]);
      expect(mockAdapter.states["entity-3"].position).toEqual([3, 3, 0]);
      expect(mockAdapter.states["entity-4"].position).toEqual([4, 4, 0]);
      expect(mockAdapter.states["entity-5"].position).toEqual([5, 5, 0]);

      expect(mockAdapter.states["entity-1"].linearVelocity).toEqual([1, 0, 0]);
      expect(mockAdapter.states["entity-2"].linearVelocity).toEqual([0, 2, 0]);
      expect(mockAdapter.states["entity-3"].linearVelocity).toEqual([0, 0, 3]);
      expect(mockAdapter.states["entity-4"].linearVelocity).toEqual([4, 0, 0]);
      expect(mockAdapter.states["entity-5"].linearVelocity).toEqual([0, 5, 0]);

      // Verify all 5 entities had forces reset
      for (let i = 1; i <= 5; i++) {
        expect(mockAdapter.resetForceCounts[`entity-${i}`]).toBeGreaterThan(0);
      }

      // Verify observables across all 5 entities match snapshot S0
      expect(runtime.observables.get("entity-1.position")).toEqual([1, 1, 0]);
      expect(runtime.observables.get("entity-2.position")).toEqual([2, 2, 0]);
      expect(runtime.observables.get("entity-3.position")).toEqual([3, 3, 0]);
      expect(runtime.observables.get("entity-4.position")).toEqual([4, 4, 0]);
      expect(runtime.observables.get("entity-5.position")).toEqual([5, 5, 0]);
    });

    it("reverts ALL 5 entities when entity-1 suffers zero quaternion corruption [0,0,0,0]", () => {
      const doc = createFiveEntityDocument();
      const initialStates: Record<string, EntityPhysicsState> = {
        "entity-1": { position: [1, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-2": { position: [2, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-3": { position: [3, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-4": { position: [4, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-5": { position: [5, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] }
      };

      const mockAdapter = createMultiEntityMockAdapter(initialStates);
      const runtime = new WorldRuntime(doc);
      runtime.setPhysicsAdapter(mockAdapter);

      runtime.step(1 / 60); // Snapshot S0

      // Corrupt entity-1 rotation quaternion to degenerate zero
      mockAdapter.states["entity-1"].rotation = [0, 0, 0, 0];
      runtime.step(1 / 60);

      expect(runtime.getConsecutiveRollbacks()).toBe(1);
      expect(mockAdapter.states["entity-1"].rotation).toEqual([0, 0, 0, 1]);

      // All 5 entities must be at S0 positions
      for (let i = 1; i <= 5; i++) {
        expect(mockAdapter.states[`entity-${i}`].position).toEqual([i, 0, 0]);
      }
    });

    it("reverts ALL 5 entities when entity-5 suffers Infinity velocity corruption", () => {
      const doc = createFiveEntityDocument();
      const initialStates: Record<string, EntityPhysicsState> = {
        "entity-1": { position: [10, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-2": { position: [20, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-3": { position: [30, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-4": { position: [40, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
        "entity-5": { position: [50, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] }
      };

      const mockAdapter = createMultiEntityMockAdapter(initialStates);
      const runtime = new WorldRuntime(doc);
      runtime.setPhysicsAdapter(mockAdapter);

      runtime.step(1 / 60); // S0

      mockAdapter.states["entity-5"].linearVelocity = [Infinity, -Infinity, NaN];
      runtime.step(1 / 60);

      expect(runtime.getConsecutiveRollbacks()).toBe(1);
      expect(mockAdapter.states["entity-5"].linearVelocity).toEqual([0, 0, 0]);

      for (let i = 1; i <= 5; i++) {
        expect(mockAdapter.states[`entity-${i}`].position).toEqual([i * 10, 0, 0]);
      }
    });
  });

  describe("Challenge 3: Consecutive Rollback Safeguard Tripping", () => {
    it("trips safeguard after 3 consecutive corruptions, halts simulation, zeros velocities, and records diagnostic error", () => {
      const doc = createFiveEntityDocument();
      const initialStates: Record<string, EntityPhysicsState> = {
        "entity-1": { position: [1, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [2, 0, 0], angularVelocity: [0, 1, 0] },
        "entity-2": { position: [2, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 3, 0], angularVelocity: [0, 0, 1] },
        "entity-3": { position: [3, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 4], angularVelocity: [1, 0, 0] },
        "entity-4": { position: [4, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [5, 5, 0], angularVelocity: [0, 0, 0] },
        "entity-5": { position: [5, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 6], angularVelocity: [0, 0, 0] }
      };

      const mockAdapter = createMultiEntityMockAdapter(initialStates);
      const runtime = new WorldRuntime(doc);
      runtime.setPhysicsAdapter(mockAdapter);

      const rollbackEvents: SelfHealingEvent[] = [];
      runtime.on("rollback", (e) => rollbackEvents.push(e));

      // Start loop simulation
      runtime.start();
      expect(runtime.isRunning).toBe(true);

      // Frame 0: Valid step to capture valid snapshot S0
      runtime.step(1 / 60);
      expect(runtime.getConsecutiveRollbacks()).toBe(0);
      expect(runtime.isSafeguardTripped).toBe(false);

      // --- Consecutive Corruption 1 ---
      mockAdapter.states["entity-2"].position = [NaN, 0, 0];
      runtime.step(1 / 60);
      expect(runtime.getConsecutiveRollbacks()).toBe(1);
      expect(runtime.isSafeguardTripped).toBe(false);
      expect(runtime.isRunning).toBe(true);
      expect(rollbackEvents.length).toBe(1);

      // --- Consecutive Corruption 2 ---
      mockAdapter.states["entity-2"].position = [0, Infinity, 0];
      runtime.step(1 / 60);
      expect(runtime.getConsecutiveRollbacks()).toBe(2);
      expect(runtime.isSafeguardTripped).toBe(false);
      expect(runtime.isRunning).toBe(true);
      expect(rollbackEvents.length).toBe(2);

      // --- Consecutive Corruption 3: SAFEGUARD TRIPPED! ---
      mockAdapter.states["entity-2"].rotation = [0, 0, 0, 0];
      runtime.step(1 / 60);

      expect(rollbackEvents.length).toBe(3);
      expect(runtime.isSafeguardTripped).toBe(true);
      expect(runtime.isRunning).toBe(false); // Halts simulation cleanly!

      // Diagnostic error verification
      expect(runtime.safeguardError).toBeDefined();
      expect(runtime.safeguardError).toContain("Self-Healing Engine: Physics suspended after 3 consecutive rollbacks");
      expect(runtime.safeguardError).toContain("entity-2");

      // Verify ALL entities have velocities zeroed out across physics adapter state
      for (let i = 1; i <= 5; i++) {
        const eId = `entity-${i}`;
        expect(mockAdapter.states[eId].linearVelocity).toEqual([0, 0, 0]);
        expect(mockAdapter.states[eId].angularVelocity).toEqual([0, 0, 0]);
        // Position should remain at valid snapshot
        expect(mockAdapter.states[eId].position).toEqual([i, 0, 0]);

        // Observables zeroed out
        expect(runtime.observables.get(`${eId}.velocity`)).toEqual([0, 0, 0]);
      }

      // Verify subsequent step calls return immediately when safeguard is tripped
      const beforeStepState = mockAdapter.states["entity-1"].position;
      runtime.step(1 / 60);
      expect(mockAdapter.states["entity-1"].position).toEqual(beforeStepState);
      expect(runtime.isSafeguardTripped).toBe(true);
    });

    it("verifies real Rapier adapter integration handles self-healing state sets & force resets without throwing", async () => {
      const realRapier = new RapierPhysicsAdapter();
      await realRapier.initialize();
      const frictionAdapter = new FrictionMapPhysicsAdapter(realRapier);

      const doc = createFiveEntityDocument();
      const runtime = new WorldRuntime(doc);
      runtime.setPhysicsAdapter(frictionAdapter);

      // Step 1: Valid initial step
      runtime.step(1 / 60);
      expect(runtime.isSafeguardTripped).toBe(false);

      // Simulate NaN corruption in Rapier state
      // Inject via setPhysicsState on entity-1
      frictionAdapter.setPhysicsState("entity-1", {
        position: [NaN, 1, 0],
        rotation: [0, 0, 0, 1],
        linearVelocity: [0, 0, 0],
        angularVelocity: [0, 0, 0]
      });

      // Step 2: WorldRuntime should detect NaN from Rapier state and rollback cleanly
      runtime.step(1 / 60);

      expect(runtime.getConsecutiveRollbacks()).toBe(1);
      expect(runtime.isSafeguardTripped).toBe(false);

      const recoveredState = frictionAdapter.getPhysicsState("entity-1");
      expect(recoveredState?.position[0]).not.toBeNaN();
      expect(recoveredState?.position[1]).toBe(1);

      frictionAdapter.dispose();
    });
  });
});
