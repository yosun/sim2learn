# Phase 0 Exploration Report: Physics Simulation Architecture & Capabilities

**Author:** Explorer 2  
**Target Path:** `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_phase0_2/handoff.md`  
**Date:** 2026-08-01  

---

## 1. Observation

### A. Physics Architecture & Simulation Loop
- **File Path:** `src/core/runtime/WorldRuntime.ts`
  - **Lines 46–50:** Fixed timestep properties:
    ```typescript
    private lastTime: number = 0;
    private accumulator: number = 0;
    private readonly fixedTimeStep = 1 / 60;
    ```
  - **Lines 421–434:** Simulation loop:
    ```typescript
    private loop = (time: number) => {
      if (!this._isRunning) return;

      const delta = (time - this.lastTime) / 1000;
      this.lastTime = time;
      this.accumulator += delta;

      while (this.accumulator >= this.fixedTimeStep) {
        this.step(this.fixedTimeStep);
        this.accumulator -= this.fixedTimeStep;
      }

      this.animationFrameId = requestAnimationFrame(this.loop);
    };
    ```
  - **Lines 436–454:** `step(deltaSeconds)` method:
    ```typescript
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
    *Observation:* Entity observables updating during physics stepping are hardcoded strictly to `"skateboard-1"`. Other dynamic physical entities do not automatically push their positions/velocities to the `ObservableGraph` inside `WorldRuntime.step()`.

### B. Rapier Integration & Physics Adapter Chain
- **File Path:** `src/adapters/physics/RapierPhysicsAdapter.ts`
  - **Lines 18–21:** Initializing Rapier World:
    ```typescript
    public async initialize(): Promise<void> {
      this.RAPIER = await import("@dimforge/rapier3d");
      this.world = new this.RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
    }
    ```
  - **Lines 23–80:** Reconciliation of entities into Rapier RigidBodies & Colliders:
    - Analyzes `document.installedModules` for `core.gravity` to configure `world.gravity`.
    - Creates `fixed()` rigid body if `rbCap.isStatic` is true, otherwise `dynamic()`.
    - Reads entity root `transform.position` and `transform.rotation` (enforcing Quaternion).
    - Creates cuboid or ball colliders based on `sizeMeters` / `radiusMeters` with `restitution` and `friction`.
    - Strictly checks unhandled capabilities via `assertNever(cap)` inside switch statement for non-physics capability types (visual.mesh, hasSurface, etc.).
  - **Lines 140–143:** Step execution:
    ```typescript
    public step(_deltaSeconds: number): void {
      if (!this.world) return;
      this.world.step();
    }
    ```
  - **Lines 181–188:** Reset method:
    ```typescript
    public reset(): void {
      this.bodies.clear();
      this.colliders.clear();
      if (this.world) {
          this.world.free();
      }
      this.world = new this.RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
    }
    ```
- **File Path:** `src/adapters/physics/FrictionMapPhysicsAdapter.ts`
  - **Lines 39–85:** Step decorator for dynamic UV surface friction sampling:
    - Wraps `inner.step(deltaSeconds)`.
    - Checks if `interaction.frictionPainting` module is installed.
    - Iterates dynamic rigid bodies, samples surface map data array `surfaceMap.data` at transformed UV coordinates `(u, v)`, and updates collider friction via `inner.setFriction(entityId, localFriction)`.

### C. Capability Definitions & Schemas
- **File Path:** `src/core/document/schema.ts`
  - **Lines 42–100:** Discriminated union `CapabilitySchema`:
    ```typescript
    export const CapabilitySchema = z.discriminatedUnion("type", [
      VisualMeshCapabilitySchema,
      RigidBodyCapabilitySchema,
      ColliderCapabilitySchema,
      SurfaceMapCapabilitySchema,
      FlagCapabilitySchema
    ]);
    ```
  - **Lines 89–92:** `FlagCapabilitySchema` includes: `"hasSurface" | "hasVelocity" | "hasPosition" | "supportsCollision" | "movable" | "hasMass" | "paintableFriction"`.
  - *Observation:* Physical capabilities such as `physics.thruster`, `physics.spring`, `physics.drag`, `physics.joint`, or `physics.forceField` are **NOT** defined in `CapabilitySchema` nor implemented in `RapierPhysicsAdapter.ts`.

### D. Undo/Redo, Reset, and Rollback State Management
- **File Path:** `src/core/commands/CommandBus.ts` & `src/core/runtime/WorldRuntime.ts`
  - **Transaction Sourcing:** Commands (`WorldCommand`) committed via `CommandBus.commit()` log a `CommittedTransaction` with an inverse command (`inverse`).
  - **Undo/Redo Execution:** `WorldRuntime.handleTransaction(transaction, isUndo)` executes the inverse command or command, updating observables, modules, and calling `this.physics.applyCommand(action)`.
  - **Reset Behavior:** `NotebookUI.handleReset()` stops simulation runtime (`runtime.stop()`), calls `runtime.physics.reset()`, and re-calls `runtime.physics.reconcile(runtime.document)`.
  - *Observation:* Physics simulation state (WASM body positions/velocities) is reset on `handleReset()`, but intermediate physics steps during play mode do NOT push state snapshots to `CommandBus`. There is currently no 1-frame rollback snapshot mechanism or state stack inside physics adapters.

### E. Physics Safety & Self-Healing Guards
- **File Path:** `src/adapters/physics/RapierPhysicsAdapter.ts` & `src/core/runtime/WorldRuntime.ts`
  - *Observation:* Neither `RapierPhysicsAdapter.step()` nor `WorldRuntime.step()` contains validation checks for `NaN` or `Infinity` in entity positions, rotations, linear velocities (`linvel()`), or angular velocities (`angvel()`).
  - If numerical overflow or division by zero occurs in physics calculations, invalid non-finite numbers propagate straight to `ObservableGraph` and R3F scene graph (`meshGroupRef.current.position.set(...)`), corrupting rendering and derived observables without recovery.

---

## 2. Logic Chain

1. **Unidirectional State Flow & Hardcoded Observables:**
   - *Observation:* `WorldRuntime.step()` manually fetches transform and velocity for `"skateboard-1"` (lines 440–447).
   - *Reasoning:* While this satisfies the single-skateboard vertical slice, adding additional dynamic entities (e.g. comparison carts, obstacles) will result in missing observable updates.
   - *Deduction:* `WorldRuntime.step()` must be refactored to dynamically iterate over all entities in `document.entities` that possess `hasPosition` or `hasVelocity` capabilities (or dynamic rigid bodies), publishing `[entityId].position` and `[entityId].velocity` to `ObservableGraph`.

2. **Absence of Multi-Regime Physical Capabilities (`physics.thruster`, `physics.spring`, etc.):**
   - *Observation:* `src/core/document/schema.ts` lacks schemas for `physics.thruster` and `physics.spring`, and `RapierPhysicsAdapter.reconcile()` / `step()` only manages `physics.rigidBody` and `physics.collider`.
   - *Reasoning:* Physical forces like thrust, spring restitution, or aerodynamic drag must be evaluated prior to `this.world.step()` during each simulation step.
   - *Deduction:* To support multi-regime STEAM capabilities:
     a) Canonical Zod schemas (`ThrusterCapabilitySchema`, `SpringCapabilitySchema`, `DragCapabilitySchema`) must be defined and included in `CapabilitySchema`.
     b) `RapierPhysicsAdapter.step(deltaSeconds)` must execute a pre-step force loop before `this.world.step()`, accumulating forces/impulses onto relevant dynamic rigid bodies.
     c) `assertNever` exhaustiveness checks in `RapierPhysicsAdapter.ts` and `WorldRenderer.tsx` must be updated to handle the new capabilities cleanly.

3. **Reset vs. Transactional Undo/Redo & Rollback Mechanics:**
   - *Observation:* `NotebookUI.tsx` handles Reset by recreating the Rapier `World` and calling `reconcile(runtime.document)`. `CommandBus` handles structural document changes (e.g. module install, parameter updates, friction paint patches).
   - *Reasoning:* Play mode modifies Rapier WASM physics state continuously without generating `CommandBus` transactions. Clicking Reset successfully restores physical objects to their authored document positions because `reconcile()` re-reads `document.entities[id].transform`. However, undoing a document modification during play mode leaves Rapier WASM physics bodies at their current simulated transforms while updating the document behind them.
   - *Deduction:* A clean physics reset requires clearing body velocities and re-synchronizing Rapier body transforms to match canonical document transforms.

4. **Necessity of Self-Healing Physics Guards & 1-Frame Rollback:**
   - *Observation:* `RapierPhysicsAdapter.step()` calls `this.world.step()` without inspecting resulting body states for `NaN` / `Infinity`.
   - *Reasoning:* High force impulses (e.g. extreme thrusters, high spring stiffness), zero-mass edge cases, or degenerate collision geometry can cause WASM numerical panics or `NaN` velocity/position vectors.
   - *Deduction:* A robust guard must be placed in `RapierPhysicsAdapter.step()` or `WorldRuntime.step()`:
     - **Pre-step snapshot / Post-step inspection:** Save previous frame's valid body transforms and velocities.
     - **Sanity check:** Iterate all dynamic bodies; if `Number.isNaN(x)` or `!Number.isFinite(x)` is detected in position or velocity:
       1) Intercept and trigger a 1-frame rollback to the last valid finite state.
       2) Zero out linear and angular velocities.
       3) Log a diagnostic error notice to `runtime.diagnostics`.
       4) Prevent `NaN` propagation to `ObservableGraph` and R3F components.

---

## 3. Caveats

1. **Scope of Physics Engine:** Investigation focused on `@dimforge/rapier3d` (WASM physics). Custom 2D or particle physics engines were not evaluated.
2. **Current Hardcoding:** The existing reference world (`skateboard.world.json`) has 2 main entities (`ramp-1` and `skateboard-1`). Multi-entity multi-body benchmark tests exist in unit test suites, but runtime observable syncing in `WorldRuntime.ts` is currently single-entity focused.
3. **No Direct Code Modifications Executed:** Per Phase 0 Exploration guidelines, no source code in `src/` was modified during this investigation.

---

## 4. Conclusion

The physics simulation architecture in Spatial Notebook is built on a solid foundation of decoupled canonical documents, Rapier 3D WASM simulation, and an `ObservableGraph` state pipeline. 

However, expanding the platform to full multi-regime physics and STEAM capabilities requires addressing 4 architectural gaps:

1. **Dynamic Entity Observable Synchronization:** Refactor `WorldRuntime.step()` to dynamically sync position and velocity for all active physical entities, eliminating hardcoded `"skateboard-1"` references.
2. **Canonical Capability Schema Expansion:** Introduce canonical Zod schemas for `physics.thruster`, `physics.spring`, and `physics.drag`, and add a pre-step force application loop in `RapierPhysicsAdapter.step()`.
3. **Self-Healing Physics Guards & 1-Frame Rollbacks:** Implement a post-step validation guard in `RapierPhysicsAdapter.step()` that detects non-finite (`NaN`/`Infinity`) states, performs a 1-frame rollback to the last known valid state, zeroes out velocities, and emits a diagnostic alert.
4. **State Reconciliation & Reset Parity:** Ensure `physics.reset()` and `reconcile()` remain perfectly aligned with transaction undo/redo so physics body positions never drift out of sync with the document.

---

## 5. Verification Method

To independently verify the observations and findings in this report:

1. **Run Automated Vitest Suite:**
   ```bash
   npx vitest run
   ```
   *Expected Result:* 4 test files pass (16/16 tests passing).

2. **Inspect Source Files for Verification:**
   - Check hardcoded entity lookup: `src/core/runtime/WorldRuntime.ts` (lines 440–447).
   - Check Rapier step loop & capability checks: `src/adapters/physics/RapierPhysicsAdapter.ts` (lines 51–65, 140–143).
   - Check capability schema union: `src/core/document/schema.ts` (lines 94–100).
   - Check reset flow: `src/ui/NotebookUI.tsx` (lines 61–68).

3. **Conditions for Invalidation:**
   - If `WorldRuntime.step()` is modified to dynamically discover and update all physical entities, finding 1.1 is invalidated.
   - If `physics.thruster` or `physics.spring` schemas are already present in `schema.ts`, finding 1.C is invalidated.
