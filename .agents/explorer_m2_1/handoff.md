# Milestone 2 (R2 Self-Healing Engine Safeguards) Handoff & Architecture Report

## 1. Observation

### 1.1 Existing Architecture & File Invariants
- **`src/core/runtime/WorldRuntime.ts`**:
  - Manages the simulation loop, observable graph, command bus, and physics adapter.
  - Line 436–454 (`step(deltaSeconds: number)`):
    ```ts
    public step(deltaSeconds: number) {
      if (this.physics) {
        this.physics.step(deltaSeconds);
        
        const transform = this.physics.getTransform("skateboard-1");
        if (transform) {
          try {
            this.observables.set("skateboard-1.position", transform.position, "physics");
          } catch(e) {}
        }

        const velocity = (this.physics as any).getVelocity?.("skateboard-1");
        if (velocity) {
          try {
            this.observables.set("skateboard-1.velocity", velocity, "physics");
          } catch(e) {}
        }
      }
    }
    ```
  - **Limitations Identified**:
    1. Hardcoded single-entity lookup: `step()` hardcodes `"skateboard-1"` instead of iterating all entities with physics capabilities.
    2. Zero validation of numeric validity: Does not check if `transform.position` or `velocity` contains `NaN`, `Infinity`, or `-Infinity`.
    3. No frame snapshot storage: `WorldRuntime` retains no previous frame history or state rollback buffer.
    4. Uncontrolled propagation: Invalid numbers flow directly into `ObservableGraph` and R3F visual components, causing browser/render crashes.

- **`src/adapters/physics/PhysicsAdapter.ts`**:
  - Lines 9–18 define the `PhysicsAdapter` interface:
    ```ts
    export interface PhysicsAdapter {
      initialize(): Promise<void>;
      reconcile(document: CanonicalWorldDocument): void;
      step(deltaSeconds: number): void;
      getTransform(entityId: string): RuntimeTransform | undefined;
      applyCommand(command: CommandSchema): void;
      setFriction?(entityId: string, friction: number): void;
      reset(): void;
      dispose(): void;
    }
    ```
  - **Limitations Identified**:
    1. Lack of full physics state readout: `getTransform` only returns `position` and `rotation`. Angular velocity is missing.
    2. Missing state setter methods: `setTransform`, `setVelocity`, or `setPhysicsState` do not exist on `PhysicsAdapter`.
    3. Missing force/torque reset methods: No method exists to reset forces/torques on rigid bodies.

- **`src/adapters/physics/RapierPhysicsAdapter.ts`**:
  - Implements Rapier 3D simulation backend.
  - Maps entity IDs to `RAPIER.RigidBody` and `RAPIER.Collider`.
  - Currently exposes `getTransform(entityId)` and `getVelocity(entityId)` (linear velocity only).
  - Does not expose `setTranslation`, `setRotation`, `setLinvel`, `setAngvel`, `resetForces`, or `resetTorques`.

- **`src/adapters/physics/FrictionMapPhysicsAdapter.ts`**:
  - Decorator/wrapper adapter around `PhysicsAdapter` (`inner`).
  - Delegates `step`, `getTransform`, `getVelocity`, `setFriction`, `reset`, `dispose` to `inner`.
  - Any new state inspection/rollback methods added to `PhysicsAdapter` must be delegated cleanly through `FrictionMapPhysicsAdapter`.

- **Build & Test Verification Status**:
  - `npm run build`: Succeeded with 0 errors (tsc & vite build).
  - `npm test`: Succeeded (8 test files, 72 unit/adversarial tests passing).

---

## 2. Logic Chain

1. **Root Cause of Physics Instability**:
   - In 3D physics engines (Rapier), extreme impulse forces, division by zero in spring/thruster calculations, zero-mass bodies, or overlapping colliders can cause numerical instability resulting in `NaN`, `Infinity`, or `-Infinity` values in position, rotation quaternions, linear velocity, or angular velocity.
2. **Impact on Spatial Notebook Architectural Invariants**:
   - Invariant 1: "The Semantic World Document is the durable source of truth."
   - Invariant 4: "Rapier is a non-authoritative runtime adapter."
   - If Rapier generates `NaN`/`Inf` and `WorldRuntime` feeds these values directly into the `ObservableGraph`, presentation layers (R3F, VectorOverlayRenderer) crash, violating presentation non-authority and state durability.
3. **Requirement for 1-Frame Rollback**:
   - When corruption occurs during `physics.step(dt)`, rolling back 1 frame to the last known valid state restores the simulation to a physically sound configuration.
   - Restoring requires:
     a) Resetting Rapier rigid body state (position, quaternion rotation, linear velocity, angular velocity).
     b) Clearing active forces and torques on the Rapier rigid body (`resetForces`, `resetTorques`).
     c) Syncing `ObservableGraph` with the valid snapshot state.
     d) Leaving `CanonicalWorldDocument` valid and untouched.
4. **Requirement for Infinite Loop / Cascading Crash Safeguard**:
   - If the root cause of corruption persists (e.g. an authored infinite force or degenerate geometry), simple rollbacks will repeat indefinitely every frame, freezing the simulation loop.
   - Maintaining a `consecutiveRollbacks` counter (with threshold e.g. `MAX_CONSECUTIVE_ROLLBACKS = 3`) allows the engine to trip a safeguard:
     a) Pause runtime simulation.
     b) Zero out velocities.
     c) Report an explicit diagnostic error in `runtime.diagnostics`.
     d) Prevent browser lockup and allow user interaction via UI panels.

---

## 3. Caveats

1. **Rapier WASM Interface**:
   - `RAPIER.RigidBody` methods `setTranslation`, `setRotation`, `setLinvel`, `setAngvel`, `resetForces`, and `resetTorques` accept a boolean `wakeUp` flag. `wakeUp = true` MUST be passed so sleeping bodies awaken upon state restoration.
2. **Quaternion Normalization & Non-Zero Check**:
   - A quaternion `[x, y, z, w]` must be finite and satisfy $x^2 + y^2 + z^2 + w^2 > 1e-8$. Degenerate quaternions (all zeros or NaN) will crash Rapier if assigned via `setRotation`.
3. **Multi-Entity Dynamics**:
   - Worlds in Spatial Notebook can have multiple dynamic rigid bodies (e.g., cart, ramp, masses, projectiles). The snapshot and validation logic MUST iterate over all active entities with physics capabilities, not just `"skateboard-1"`.
4. **Performance Impact**:
   - Capturing 3D vectors and quaternions for ~10–100 entities per frame (60 FPS) incurs microsecond-level overhead in JavaScript, which is negligible compared to WASM physics stepping.

---

## 4. Conclusion & Implementation Strategy

### 4.1 Interface Contract Enhancements (`PhysicsAdapter.ts`)
Extend `PhysicsAdapter` to include full physics state read/write and force reset:

```ts
export interface EntityPhysicsState {
  position: [number, number, number];
  rotation: [number, number, number, number]; // Quaternion [x, y, z, w]
  linearVelocity: [number, number, number];
  angularVelocity: [number, number, number];
}

export interface PhysicsAdapter {
  initialize(): Promise<void>;
  reconcile(document: CanonicalWorldDocument): void;
  step(deltaSeconds: number): void;
  getTransform(entityId: string): RuntimeTransform | undefined;
  getVelocity(entityId: string): [number, number, number] | undefined;
  
  // New self-healing capabilities
  getPhysicsState(entityId: string): EntityPhysicsState | undefined;
  setPhysicsState(entityId: string, state: EntityPhysicsState): void;
  resetForces(entityId: string): void;

  applyCommand(command: CommandSchema): void;
  setFriction?(entityId: string, friction: number): void;
  reset(): void;
  dispose(): void;
}
```

### 4.2 Adapter Implementation (`RapierPhysicsAdapter.ts` & `FrictionMapPhysicsAdapter.ts`)
In `RapierPhysicsAdapter`:
- `getPhysicsState(entityId)`:
  Reads `body.translation()`, `body.rotation()`, `body.linvel()`, `body.angvel()`.
- `setPhysicsState(entityId, state)`:
  - `body.setTranslation({ x: state.position[0], y: state.position[1], z: state.position[2] }, true)`
  - `body.setRotation({ x: state.rotation[0], y: state.rotation[1], z: state.rotation[2], w: state.rotation[3] }, true)`
  - `body.setLinvel({ x: state.linearVelocity[0], y: state.linearVelocity[1], z: state.linearVelocity[2] }, true)`
  - `body.setAngvel({ x: state.angularVelocity[0], y: state.angularVelocity[1], z: state.angularVelocity[2] }, true)`
- `resetForces(entityId)`:
  - `body.resetForces(true)`
  - `body.resetTorques(true)`

In `FrictionMapPhysicsAdapter`:
- Pass through `getPhysicsState`, `setPhysicsState`, `resetForces` directly to `this.inner`.

### 4.3 Validation Logic (`WorldRuntime.ts`)
Create a strict numeric validator:

```ts
export function isFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

export function isValidVector3(vec: [number, number, number] | undefined | null): boolean {
  if (!vec || vec.length !== 3) return false;
  return isFiniteNumber(vec[0]) && isFiniteNumber(vec[1]) && isFiniteNumber(vec[2]);
}

export function isValidQuaternion(quat: [number, number, number, number] | undefined | null): boolean {
  if (!quat || quat.length !== 4) return false;
  const [x, y, z, w] = quat;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z) || !isFiniteNumber(w)) return false;
  const magSq = x * x + y * y + z * z + w * w;
  return Number.isFinite(magSq) && magSq > 1e-8;
}

export function validateEntityPhysicsState(state: EntityPhysicsState): { valid: boolean; reason?: string } {
  if (!isValidVector3(state.position)) {
    return { valid: false, reason: `Invalid position: [${state.position?.join(', ')}]` };
  }
  if (!isValidQuaternion(state.rotation)) {
    return { valid: false, reason: `Invalid rotation quaternion: [${state.rotation?.join(', ')}]` };
  }
  if (!isValidVector3(state.linearVelocity)) {
    return { valid: false, reason: `Invalid linear velocity: [${state.linearVelocity?.join(', ')}]` };
  }
  if (!isValidVector3(state.angularVelocity)) {
    return { valid: false, reason: `Invalid angular velocity: [${state.angularVelocity?.join(', ')}]` };
  }
  return { valid: true };
}
```

### 4.4 `WorldRuntime.step(dt)` Implementation Strategy

```ts
export interface FramePhysicsSnapshot {
  timestamp: number;
  entities: Record<string, EntityPhysicsState>;
  observables: Record<string, unknown>;
}

export class WorldRuntime {
  private lastValidSnapshot: FramePhysicsSnapshot | null = null;
  private consecutiveRollbacks: number = 0;
  public static readonly MAX_CONSECUTIVE_ROLLBACKS = 3;
  public isSafeguardTripped: boolean = false;
  public safeguardError?: string;

  public step(deltaSeconds: number) {
    if (this.isSafeguardTripped || !this.physics) return;

    // 1. Capture snapshot prior to step if none exists
    if (!this.lastValidSnapshot) {
      this.lastValidSnapshot = this.capturePhysicsSnapshot();
    }

    // 2. Step physics simulation
    this.physics.step(deltaSeconds);

    // 3. Post-step validation across ALL entities with physics capability
    const validation = this.validateCurrentPhysicsState();

    if (validation.valid) {
      // Success! Reset consecutive rollback counter
      this.consecutiveRollbacks = 0;
      // Update last known valid snapshot
      this.lastValidSnapshot = this.capturePhysicsSnapshot();
      // Sync observables for all entities
      this.syncPhysicsToObservables();
    } else {
      // CORRUPTION DETECTED!
      this.consecutiveRollbacks++;
      console.warn(
        `[WorldRuntime Self-Healing] Corruption detected on entity '${validation.corruptedEntityId}': ${validation.reason}. ` +
        `Attempting 1-frame rollback (Attempt ${this.consecutiveRollbacks}/${WorldRuntime.MAX_CONSECUTIVE_ROLLBACKS}).`
      );

      if (this.consecutiveRollbacks >= WorldRuntime.MAX_CONSECUTIVE_ROLLBACKS) {
        // Cascade prevention: Trip safeguard and suspend simulation safely
        this.tripSafeguard(validation.corruptedEntityId!, validation.reason!);
      } else if (this.lastValidSnapshot) {
        // Execute clean 1-frame rollback
        this.rollbackToSnapshot(this.lastValidSnapshot);
      }
    }
  }

  private capturePhysicsSnapshot(): FramePhysicsSnapshot {
    const entityStates: Record<string, EntityPhysicsState> = {};
    for (const [entityId, entity] of Object.entries(this.document.entities)) {
      const hasPhysics = entity.capabilities.some(c => c.type === "physics.rigidBody");
      if (hasPhysics && this.physics) {
        const state = this.physics.getPhysicsState(entityId);
        if (state) {
          entityStates[entityId] = state;
        }
      }
    }
    return {
      timestamp: performance.now(),
      entities: entityStates,
      observables: { ...this.observables.getAllValues() }
    };
  }

  private rollbackToSnapshot(snapshot: FramePhysicsSnapshot) {
    if (!this.physics) return;

    for (const [entityId, state] of Object.entries(snapshot.entities)) {
      this.physics.setPhysicsState(entityId, state);
      this.physics.resetForces(entityId);
    }
    // Re-sync observables
    this.syncPhysicsToObservables();
  }

  private tripSafeguard(entityId: string, reason: string) {
    this.isSafeguardTripped = true;
    this.stop(); // Stop animation loop
    this.safeguardError = `Self-Healing Engine: Physics suspended after ${WorldRuntime.MAX_CONSECUTIVE_ROLLBACKS} consecutive rollbacks due to instability in entity '${entityId}' (${reason}).`;
    
    // Zero out velocities on all bodies to prevent further explosions
    if (this.lastValidSnapshot && this.physics) {
      for (const [eId, state] of Object.entries(this.lastValidSnapshot.entities)) {
        this.physics.setPhysicsState(eId, {
          ...state,
          linearVelocity: [0, 0, 0],
          angularVelocity: [0, 0, 0]
        });
        this.physics.resetForces(eId);
      }
    }
    console.error(`[WorldRuntime Self-Healing Safeguard TRIPPED] ${this.safeguardError}`);
  }

  private syncPhysicsToObservables() {
    if (!this.physics) return;
    for (const [entityId, entity] of Object.entries(this.document.entities)) {
      const hasPhysics = entity.capabilities.some(c => c.type === "physics.rigidBody");
      if (hasPhysics) {
        const state = this.physics.getPhysicsState(entityId);
        if (state) {
          try {
            this.observables.set(`${entityId}.position`, state.position, "physics");
            this.observables.set(`${entityId}.velocity`, state.linearVelocity, "physics");
          } catch (e) {}
        }
      }
    }
  }
}
```

---

## 5. Verification Method

### 5.1 Automated Unit & Integration Testing (`Vitest`)
1. **`PhysicsAdapter` Contract Tests**:
   - Create a test verifying `getPhysicsState`, `setPhysicsState`, and `resetForces` on `RapierPhysicsAdapter` and `FrictionMapPhysicsAdapter`.
   - Verify setting position, quaternion rotation, linear velocity, and angular velocity restores state identically in Rapier simulation.

2. **`WorldRuntime` Self-Healing Tests**:
   - **NaN/Infinity Rollback Test**:
     - Initialize `WorldRuntime` with a valid world document.
     - Step 1 frame to record initial valid snapshot.
     - Manually inject `NaN` into entity velocity/position (or apply an impulse of `[NaN, 0, 0]`).
     - Step `WorldRuntime.step(1/60)`.
     - Assert that `consecutiveRollbacks` increased, entity state was restored to valid pre-step state, and no `NaN` leaked into `ObservableGraph`.
   - **Cascading Crash / Infinite Loop Prevention Test**:
     - Continuously inject `Infinity` or `NaN` into entity state over 3 consecutive steps.
     - Assert `isSafeguardTripped === true`, simulation stopped, velocities zeroed out, and `safeguardError` populated in `runtime.diagnostics`.

3. **Command & Pipeline Pass-Through Tests**:
   - Run `npm run build && npm test` to ensure all 72 existing tests pass cleanly without regression.

### 5.2 Browser & E2E Verification (`Playwright`)
1. Launch dev server and open browser.
2. Verify golden world loads cleanly without console warnings/errors.
3. Test Play / Pause / Reset interactions.
4. Execute synthetic NaN injection in browser console (`window.__runtime.physics.setPhysicsState(...)`) and verify self-healing banner/recovery in DiagnosticsPanel.
