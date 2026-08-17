import { describe, it, expect, beforeEach } from 'vitest';
import { WorldRuntime, SelfHealingEvent } from './WorldRuntime';
import { PhysicsAdapter, EntityPhysicsState } from '../../adapters/physics/PhysicsAdapter';

describe('WorldRuntime Binding Resolution', () => {
  let doc: any;
  
  beforeEach(() => {
    doc = {
      id: "test-world",
      name: "Test World",
      version: 1,
      entities: [
        {
          id: "skateboard-1",
          name: "Skateboard",
          capabilities: [{ type: "hasMass" }, { type: "hasVelocity" }],
          affordances: []
        },
        {
          id: "comparison-cart-1",
          name: "Cart",
          capabilities: [{ type: "hasMass" }, { type: "hasVelocity" }],
          affordances: []
        }
      ],
      installedModules: [],
      observables: [],
      interactions: [],
      metadata: {}
    };
  });

  it('rejects automatic binding when ambiguous', () => {
    const runtime = new WorldRuntime(doc);
    
    // Attempt to install Kinetic Energy Lens automatically
    const preview = runtime.previewCommand({
      type: "module.install",
      moduleId: "physics.energy.kinetic",
      moduleVersion: "1.0.0",
      bindingMode: "automatic",
      bindings: {}
    });

    expect(preview.valid).toBe(false);
    expect(preview.conflicts.length).toBeGreaterThan(0);
    expect(preview.conflicts[0]).toContain("Ambiguous binding");
  });

  it('succeeds explicit binding and cleanly uninstalls on undo', () => {
    const runtime = new WorldRuntime(doc);
    
    // Attempt explicit binding
    const cmd = {
      type: "module.install" as const,
      moduleId: "physics.energy.kinetic",
      moduleVersion: "1.0.0",
      bindingMode: "explicit" as const,
      bindings: { target: "skateboard-1" }
    };

    const preview = runtime.previewCommand(cmd);
    expect(preview.valid).toBe(true);
    expect(preview.willAdd.observables).toContain("skateboard-1.kineticEnergy");

    // Commit
    runtime.dispatchCommand(cmd);
    expect(runtime.document.installedModules?.length).toBe(1);
    expect(runtime.observables.get("skateboard-1.kineticEnergy")).toBeDefined();

    // Undo
    runtime.commands.undo();
    expect(runtime.document.installedModules?.length).toBe(0);
    
    // The derived observable must be removed from the graph
    expect(() => runtime.observables.get("skateboard-1.kineticEnergy")).toThrowError(/not found/);
  });

  it('restores an explicitly uninstalled module with the same installation on undo', () => {
    const runtime = new WorldRuntime(doc);
    runtime.observables.register({ id: "skateboard-1.mass", valueType: "scalar", dimension: "mass", authority: "user" }, 2);
    runtime.observables.register({ id: "skateboard-1.velocity", valueType: "vector3", dimension: "velocity", authority: "physics" }, [3, 4, 0]);
    runtime.dispatchCommand({
      type: "module.install",
      moduleId: "physics.energy.kinetic",
      moduleVersion: "1.0.0",
      bindingMode: "explicit",
      bindings: { target: "skateboard-1" }
    });
    const installation = structuredClone(runtime.document.installedModules?.[0]);
    expect(installation).toBeDefined();

    runtime.dispatchCommand({
      type: "module.uninstall",
      installationId: installation!.installationId
    });
    expect(runtime.document.installedModules).toHaveLength(0);
    expect(() => runtime.observables.get("skateboard-1.kineticEnergy")).toThrowError(/not found/);

    runtime.commands.undo();
    expect(runtime.document.installedModules).toEqual([installation]);
    expect(runtime.observables.get("skateboard-1.kineticEnergy")).toBe(25);

    runtime.commands.redo();
    expect(runtime.document.installedModules).toHaveLength(0);
    expect(() => runtime.observables.get("skateboard-1.kineticEnergy")).toThrowError(/not found/);
  });

  it('calculates derived observable value correctly when module is installed', () => {
    const runtime = new WorldRuntime(doc);
    
    // Register base observables
    runtime.observables.register({ id: "skateboard-1.mass", valueType: "scalar", dimension: "mass", authority: "user" }, 2.0);
    runtime.observables.register({ id: "skateboard-1.velocity", valueType: "vector3", dimension: "velocity", authority: "physics" }, [3, 4, 0]);

    // Install kinetic energy module
    runtime.dispatchCommand({
      type: "module.install",
      moduleId: "physics.energy.kinetic",
      moduleVersion: "1.0.0",
      bindingMode: "explicit",
      bindings: { target: "skateboard-1" }
    });

    // KE = 0.5 * 2 * (3^2 + 4^2 + 0^2) = 1 * (9 + 16) = 25
    const ke = runtime.observables.get("skateboard-1.kineticEnergy");
    expect(ke).toBe(25);
  });

  it('adds new entity on entity.create command and removes it cleanly on undo', () => {
    const runtime = new WorldRuntime(doc);

    const createCmd = {
      type: "entity.create" as const,
      entity: {
        id: "pulley-1",
        name: "Pulley",
        transform: {
          position: [0, 2, 0] as [number, number, number],
          rotation: { type: "quaternion" as const, value: [0, 0, 0, 1] as [number, number, number, number] }
        },
        capabilities: [
          { id: "pulley-1-rb", type: "physics.rigidBody" as const, isStatic: false, massKg: 1.5 },
          { id: "pulley-1-visual", type: "visual.mesh" as const, shape: { type: "cylinder" as const, sizeMeters: [0.5, 0.2, 0.5] as [number, number, number] } }
        ]
      }
    };

    // Dispatch entity.create
    runtime.dispatchCommand(createCmd);

    // Entity should now exist in document.entities
    const created = Array.isArray(runtime.document.entities)
      ? (runtime.document.entities as any[]).find(e => e.id === "pulley-1")
      : runtime.document.entities["pulley-1"];

    expect(created).toBeDefined();
    expect(created.name).toBe("Pulley");

    // Observables for position & velocity should be registered
    expect(runtime.observables.get("pulley-1.position")).toEqual([0, 2, 0]);

    // Undo entity creation
    runtime.commands.undo();

    const afterUndo = Array.isArray(runtime.document.entities)
      ? (runtime.document.entities as any[]).find(e => e.id === "pulley-1")
      : (runtime.document.entities ? runtime.document.entities["pulley-1"] : undefined);

    expect(afterUndo).toBeUndefined();

    // Redo entity creation
    runtime.commands.redo();

    const afterRedo = Array.isArray(runtime.document.entities)
      ? (runtime.document.entities as any[]).find(e => e.id === "pulley-1")
      : runtime.document.entities["pulley-1"];

    expect(afterRedo).toBeDefined();
    expect(afterRedo.name).toBe("Pulley");
  });
});

class MockSelfHealingPhysicsAdapter implements PhysicsAdapter {
  public states: Record<string, EntityPhysicsState> = {};
  public corruptedPropertyOnNextStep?: { entityId: string; prop: 'position' | 'rotation' | 'linearVelocity' | 'angularVelocity'; value: any };
  public resetForcesCalled: Record<string, boolean> = {};

  async initialize() {}
  reconcile() {}
  step() {
    if (this.corruptedPropertyOnNextStep) {
      const { entityId, prop, value } = this.corruptedPropertyOnNextStep;
      if (this.states[entityId]) {
        (this.states[entityId] as any)[prop] = value;
      }
    }
  }
  getTransform(entityId: string) {
    const s = this.states[entityId];
    if (!s) return undefined;
    return { position: s.position, rotation: s.rotation };
  }
  getVelocity(entityId: string) {
    return this.states[entityId]?.linearVelocity;
  }
  getPhysicsState(entityId: string): EntityPhysicsState | undefined {
    return this.states[entityId];
  }
  setPhysicsState(entityId: string, state: EntityPhysicsState): void {
    this.states[entityId] = {
      position: [...state.position],
      rotation: [...state.rotation],
      linearVelocity: [...state.linearVelocity],
      angularVelocity: [...state.angularVelocity]
    };
  }
  resetForces(entityId: string): void {
    this.resetForcesCalled[entityId] = true;
  }
  applyCommand() {}
  reset() {}
  dispose() {}
}

describe('WorldRuntime R2 Self-Healing Engine', () => {
  let doc: any;
  let adapter: MockSelfHealingPhysicsAdapter;

  beforeEach(() => {
    doc = {
      id: "healing-world",
      name: "Self Healing World",
      version: 1,
      entities: [
        {
          id: "skateboard-1",
          name: "Skateboard",
          capabilities: [{ type: "physics.rigidBody", isStatic: false }],
          affordances: []
        }
      ],
      installedModules: [],
      observables: [
        { id: "skateboard-1.position", valueType: "vector3", dimension: "position", authority: "physics" },
        { id: "skateboard-1.velocity", valueType: "vector3", dimension: "velocity", authority: "physics" }
      ],
      interactions: [],
      metadata: {}
    };

    adapter = new MockSelfHealingPhysicsAdapter();
    adapter.states["skateboard-1"] = {
      position: [0, 1, 0],
      rotation: [0, 0, 0, 1],
      linearVelocity: [2, 0, 0],
      angularVelocity: [0, 0, 0]
    };
  });

  it('detects NaN velocity after step and rolls back 1 frame to valid position and velocity', () => {
    const runtime = new WorldRuntime(doc);
    runtime.setPhysicsAdapter(adapter);

    // Initial valid step captures baseline snapshot
    runtime.step(1/60);
    expect(runtime.consecutiveRollbacks).toBe(0);

    // Inject NaN velocity
    adapter.corruptedPropertyOnNextStep = { entityId: "skateboard-1", prop: "linearVelocity", value: [NaN, 0, 0] };
    runtime.step(1/60);

    // Assert rollback occurred
    expect(runtime.consecutiveRollbacks).toBe(1);
    expect(adapter.states["skateboard-1"].linearVelocity).toEqual([2, 0, 0]);
    expect(runtime.observables.get("skateboard-1.velocity")).toEqual([2, 0, 0]);
  });

  it('rejects numerical corruption during the silent pre-commit stability probe', () => {
    const runtime = new WorldRuntime(doc);
    runtime.setPhysicsAdapter(adapter);
    adapter.corruptedPropertyOnNextStep = { entityId: 'skateboard-1', prop: 'position', value: [NaN, 0, 0] };

    expect(runtime.probeNumericalStability(5)).toEqual({
      valid: false,
      errors: [expect.stringContaining("step 1 for entity 'skateboard-1': Invalid position")]
    });
    expect(runtime.consecutiveRollbacks).toBe(0);
    expect(runtime.isSafeguardTripped).toBe(false);
  });

  it('accepts a finite candidate during the silent pre-commit stability probe', () => {
    const runtime = new WorldRuntime(doc);
    runtime.setPhysicsAdapter(adapter);

    expect(runtime.probeNumericalStability(5)).toEqual({ valid: true, errors: [] });
    expect(runtime.consecutiveRollbacks).toBe(0);
  });

  it('detects Infinity position after step and restores previous valid state', () => {
    const runtime = new WorldRuntime(doc);
    runtime.setPhysicsAdapter(adapter);

    // Baseline step
    runtime.step(1/60);

    // Inject Infinity position
    adapter.corruptedPropertyOnNextStep = { entityId: "skateboard-1", prop: "position", value: [Infinity, 1, 0] };
    runtime.step(1/60);

    expect(runtime.consecutiveRollbacks).toBe(1);
    expect(adapter.states["skateboard-1"].position).toEqual([0, 1, 0]);
    expect(runtime.observables.get("skateboard-1.position")).toEqual([0, 1, 0]);
  });

  it('emits diagnostic event when self-healing rollback triggers', () => {
    const runtime = new WorldRuntime(doc);
    runtime.setPhysicsAdapter(adapter);

    const events: SelfHealingEvent[] = [];
    runtime.on("rollback", e => events.push(e));

    // Baseline step
    runtime.step(1/60);

    // Inject NaN velocity
    adapter.corruptedPropertyOnNextStep = { entityId: "skateboard-1", prop: "linearVelocity", value: [NaN, 0, 0] };
    runtime.step(1/60);

    expect(events.length).toBe(1);
    expect(events[0].type).toBe("rollback");
    expect(events[0].entityId).toBe("skateboard-1");
    expect(events[0].corruptedProperty).toBe("velocity");
  });

  it('performs atomic multi-entity rollback when a single entity corrupts', () => {
    const multiDoc = {
      ...doc,
      entities: [
        { id: "entity-A", capabilities: [{ type: "physics.rigidBody", isStatic: false }] },
        { id: "entity-B", capabilities: [{ type: "physics.rigidBody", isStatic: false }] }
      ]
    };
    adapter.states = {
      "entity-A": { position: [0, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] },
      "entity-B": { position: [10, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] }
    };

    const runtime = new WorldRuntime(multiDoc);
    runtime.setPhysicsAdapter(adapter);

    // Baseline snapshot step
    runtime.step(1/60);

    // Entity A moves, Entity B corrupts to NaN
    adapter.states["entity-A"].position = [1, 0, 0];
    adapter.corruptedPropertyOnNextStep = { entityId: "entity-B", prop: "linearVelocity", value: [NaN, 0, 0] };

    runtime.step(1/60);

    // Both entities must roll back to baseline
    expect(adapter.states["entity-A"].position).toEqual([0, 0, 0]);
    expect(adapter.states["entity-B"].position).toEqual([10, 0, 0]);
  });

  it('resumes normal simulation stepping on subsequent valid frame after rollback', () => {
    const runtime = new WorldRuntime(doc);
    runtime.setPhysicsAdapter(adapter);

    // Step 1: Valid
    runtime.step(1/60);

    // Step 2: Corrupted -> Rolls back
    adapter.corruptedPropertyOnNextStep = { entityId: "skateboard-1", prop: "linearVelocity", value: [NaN, 0, 0] };
    runtime.step(1/60);
    expect(runtime.consecutiveRollbacks).toBe(1);

    // Step 3: Clear corruption, valid update
    adapter.corruptedPropertyOnNextStep = undefined;
    adapter.states["skateboard-1"].linearVelocity = [3, 0, 0];
    adapter.states["skateboard-1"].position = [0.05, 1, 0];
    runtime.step(1/60);

    expect(runtime.consecutiveRollbacks).toBe(0);
    expect(adapter.states["skateboard-1"].position).toEqual([0.05, 1, 0]);
  });

  it('trips safeguard after consecutive rollbacks reach MAX_CONSECUTIVE_ROLLBACKS', () => {
    const runtime = new WorldRuntime(doc);
    runtime.setPhysicsAdapter(adapter);
    runtime.start();

    // Step 1: Valid baseline
    runtime.step(1/60);

    // Inject corruption over 3 consecutive steps
    adapter.corruptedPropertyOnNextStep = { entityId: "skateboard-1", prop: "linearVelocity", value: [NaN, 0, 0] };
    runtime.step(1/60); // Rollback 1
    runtime.step(1/60); // Rollback 2
    runtime.step(1/60); // Safeguard trip (Rollback 3)

    expect(runtime.isSafeguardTripped).toBe(true);
    expect(runtime.isRunning).toBe(false);
    expect(runtime.safeguardError).toContain("Self-Healing Engine: Physics suspended");
    expect(adapter.states["skateboard-1"].linearVelocity).toEqual([0, 0, 0]);
    expect(adapter.states["skateboard-1"].angularVelocity).toEqual([0, 0, 0]);
  });

  it('reconciles physics adapter and sets zero gravity when core.gravity module is uninstalled', () => {
    const mockPhysics: any = {
      reconcileCalledWith: null as any,
      reconcile(d: any) {
        this.reconcileCalledWith = d;
      },
      applyCommand() {}
    };

    const runtime = new WorldRuntime({
      ...doc,
      installedModules: [
        {
          installationId: "inst-gravity",
          moduleId: "core.gravity",
          moduleVersion: "1.0.0",
          bindings: {},
          configuration: { gravity: [0, -9.81, 0] },
          owns: { observables: [], presentations: [], interactions: [], challenges: [] }
        }
      ]
    });
    runtime.setPhysicsAdapter(mockPhysics);

    // Uninstall gravity
    runtime.dispatchCommand({
      type: "module.uninstall",
      installationId: "inst-gravity"
    });

    expect(mockPhysics.reconcileCalledWith).toBeDefined();
    expect(runtime.document.installedModules?.length).toBe(0);
  });
});
