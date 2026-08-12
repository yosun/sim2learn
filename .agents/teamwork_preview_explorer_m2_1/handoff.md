# Handoff Report: Milestone 2 — Self-Healing Engine Safeguards & Dynamic Observable Synchronization

## 1. Observation

### Codebase Inspection Findings

1. **Hardcoded Entity Observables in `WorldRuntime.ts`**:
   - `src/core/runtime/WorldRuntime.ts` lines 110-113:
     ```typescript
     110: let initialValue: unknown = 0;
     111: if (obs.id === "skateboard-1.mass") initialValue = 2.5;
     112: if (obs.id === "skateboard-1.position") initialValue = [0, 1, 0];
     113: if (obs.id === "skateboard-1.velocity") initialValue = [0, 0, 0];
     ```
   - `src/core/runtime/WorldRuntime.ts` lines 440-452:
     ```typescript
     440: const transform = this.physics.getTransform("skateboard-1");
     441: if (transform) {
     442:   try {
     443:     this.observables.set("skateboard-1.position", transform.position, "physics");
     444:   } catch(e) {}
     445: }
     446: 
     447: const velocity = (this.physics as any).getVelocity?.("skateboard-1");
     448: if (velocity) {
     449:   try {
     450:     this.observables.set("skateboard-1.velocity", velocity, "physics");
     451:   } catch(e) {}
     452: }
     ```
   - *Analysis*: Observable synchronization during `WorldRuntime.step()` strictly queries hardcoded `"skateboard-1"`. Any second dynamic entity (such as `"comparison-cart-1"` in `WorldRuntime.test.ts`) receives no physics position or velocity observable updates.

2. **Absence of Physics Anomaly Inspection & Rollback in `RapierPhysicsAdapter.ts`**:
   - `src/adapters/physics/RapierPhysicsAdapter.ts` lines 148-151:
     ```typescript
     148: public step(_deltaSeconds: number): void {
     149:   if (!this.world) return;
     150:   this.world.step();
     151: }
     ```
   - *Analysis*: `RapierPhysicsAdapter` invokes `this.world.step()` directly without pre-step snapshotting or post-step non-finite (`NaN`, `Infinity`) detection. If extreme forces or invalid mathematical states cause numerical instability, non-finite values propagate directly into `getTransform()` and `getVelocity()`, which can pollute `ObservableGraph`, break rendering computations, and crash the runtime.

3. **PhysicsAdapter Interface Signature Gaps**:
   - `src/adapters/physics/PhysicsAdapter.ts` lines 9-18:
     ```typescript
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
   - *Analysis*: `getVelocity` is currently optional/ad-hoc casted (`(this.physics as any).getVelocity`). It lacks formal declaration on the `PhysicsAdapter` interface. Furthermore, there is no diagnostic logging mechanism for reporting engine recovery events to `WorldRuntime`.

4. **Existing Diagnostics Pipeline Structure**:
   - `src/core/runtime/WorldRuntime.ts` lines 466-473:
     ```typescript
     (candidate as any).diagnostics = {
       notices: normalized.notices,
       parity: diagnostics
     };
     ```
   - `src/ui/DiagnosticsPanel.tsx` lines 4-15:
     ```typescript
     const diagnostics = (runtime as any).diagnostics;
     const notices = diagnostics.notices || [];
     ```
   - *Analysis*: `runtime.diagnostics.notices` is an array consumed by `DiagnosticsPanel.tsx` to render runtime events. Self-healing safeguards can seamlessly append diagnostic notices to `runtime.diagnostics.notices` without requiring UI schema changes.

---

## 2. Logic Chain

From the observations above, the architectural design follows a 4-step logic chain:

1. **Pre-Step Finite State Snapshotting (Observation #2)**:
   - *Reasoning*: To rollback a corrupted rigid body after a failed simulation step, the engine must store its state *immediately before* the step.
   - *Design*: Maintain a `lastValidSnapshots` map in `RapierPhysicsAdapter` (key: `entityId`, value: `{ position: [x,y,z], rotation: [x,y,z,w], linearVelocity: [vx,vy,vz], angularVelocity: [wx,wy,wz] }`).
   - *Validation*: Prior to calling `world.step()`, iterate over all dynamic rigid bodies (`!rbCap.isStatic` / `body.bodyType() === RAPIER.RigidBodyType.Dynamic`). Check every component of position, quaternion rotation, linear velocity, and angular velocity with `Number.isFinite()`. If all 13 numbers are finite, save/overwrite the snapshot for that `entityId`.

2. **Post-Step Non-Finite Inspection & Recovery (Observation #2 & #3)**:
   - *Reasoning*: Post-step inspection must detect `NaN`, `Infinity`, or `-Infinity` immediately after `world.step()` and perform targeted recovery before any queries leave the physics adapter.
   - *Design*: Immediately following `world.step()`, iterate over all dynamic rigid bodies:
     - Read current `translation()`, `rotation()`, `linvel()`, `angvel()`.
     - Check if any component fails `Number.isFinite(val)`.
     - If non-finite values are detected on `entityId`:
       1. Retrieve `snapshot = lastValidSnapshots.get(entityId)`.
       2. Restore translation: `body.setTranslation({ x: snapshot.position[0], y: snapshot.position[1], z: snapshot.position[2] }, true)`.
       3. Restore rotation: `body.setRotation({ x: snapshot.rotation[0], y: snapshot.rotation[1], z: snapshot.rotation[2], w: snapshot.rotation[3] }, true)`.
       4. Zero out velocities: `body.setLinvel({ x: 0, y: 0, z: 0 }, true)` and `body.setAngvel({ x: 0, y: 0, z: 0 }, true)`.
       5. Emit diagnostic notice:
          ```json
          {
            "operation": "self_healing_rollback",
            "path": "physics.body.<entityId>",
            "source": { "issue": "Non-finite numbers detected post-step (NaN/Infinity)" },
            "result": { "restoredPosition": snapshot.position, "velocity": [0, 0, 0] }
          }
          ```

3. **Diagnostic Notice Integration (Observation #4)**:
   - *Reasoning*: The self-healing action must be transparently reported without crashing the loop.
   - *Design*: Add `onDiagnosticNotice?: (notice: any) => void` callback to `PhysicsAdapter` interface. `WorldRuntime` subscribes during adapter initialization and appends notices directly into `this.diagnostics.notices`. `DiagnosticsPanel.tsx` will display these rollbacks automatically.

4. **Dynamic Observable Synchronization (Observation #1)**:
   - *Reasoning*: Hardcoded `"skateboard-1"` prevents support for arbitrary or multiple entities in a scene.
   - *Design*: In `WorldRuntime.step()`, loop dynamically over `Object.keys(this.document.entities)`:
     - Query `this.physics.getTransform(entityId)` -> if exists and `${entityId}.position` is registered in `this.observables`, call `this.observables.set(`${entityId}.position`, transform.position, "physics")`.
     - Query `this.physics.getVelocity(entityId)` -> if exists and `${entityId}.velocity` is registered in `this.observables`, call `this.observables.set(`${entityId}.velocity`, velocity, "physics")`.
   - In `WorldRuntime.initializeObservables()`: Dynamically initialize registered position/velocity observables using the entity's authored transform/velocity or defaults, removing hardcoded string checks.

---

## 3. Caveats

1. **Static vs. Dynamic Rigid Bodies**:
   - Static bodies (e.g. ramp ground planes) do not change state during `world.step()`. Snapshotting and post-step inspection should target dynamic bodies to avoid unnecessary allocations per frame.

2. **Absence of Prior Valid Snapshot**:
   - If a body experiences `NaN` on its very first step (e.g., if initial configuration was corrupted), a fallback snapshot should be synthesized from the entity's canonical document transform with `[0, 0, 0]` initial velocity.

3. **Read-Only Scope**:
   - This document contains the complete design proposal. Direct implementation in `src/` will be performed by Implementer agents.

---

## 4. Conclusion & Architectural Specification

### Interface & Class Specifications

#### A. Updated `src/adapters/physics/PhysicsAdapter.ts`
```typescript
import { CanonicalWorldDocument } from "../../core/document/schema";
import { WorldCommand as CommandSchema } from "../../core/commands/schema";

export interface RuntimeTransform {
  position: [number, number, number];
  rotation: [number, number, number, number]; // quaternion
}

export interface PhysicsDiagnosticNotice {
  operation: "self_healing_rollback";
  path: string;
  source: { issue: string; [key: string]: unknown };
  result: { restoredPosition: [number, number, number]; velocity: [0, 0, 0] };
}

export interface PhysicsAdapter {
  initialize(): Promise<void>;
  reconcile(document: CanonicalWorldDocument): void;
  step(deltaSeconds: number): void;
  getTransform(entityId: string): RuntimeTransform | undefined;
  getVelocity(entityId: string): [number, number, number] | undefined;
  getAngularVelocity?(entityId: string): [number, number, number] | undefined;
  applyCommand(command: CommandSchema): void;
  setFriction?(entityId: string, friction: number): void;
  onDiagnosticNotice?: (notice: PhysicsDiagnosticNotice) => void;
  reset(): void;
  dispose(): void;
}
```

#### B. Updated `src/adapters/physics/RapierPhysicsAdapter.ts` (Core Logic)
```typescript
interface RigidBodySnapshot {
  position: [number, number, number];
  rotation: [number, number, number, number];
  linearVelocity: [number, number, number];
  angularVelocity: [number, number, number];
}

export class RapierPhysicsAdapter implements PhysicsAdapter {
  // ... existing fields
  private lastValidSnapshots = new Map<string, RigidBodySnapshot>();
  public onDiagnosticNotice?: (notice: PhysicsDiagnosticNotice) => void;

  private isVectorFinite(vec: number[]): boolean {
    return vec.every(n => Number.isFinite(n));
  }

  public step(_deltaSeconds: number): void {
    if (!this.world) return;

    // 1. PRE-STEP SNAPSHOTTING
    for (const [entityId, body] of this.bodies.entries()) {
      if (body.bodyType() === this.RAPIER.RigidBodyType.Dynamic) {
        const pos = body.translation();
        const rot = body.rotation();
        const lin = body.linvel();
        const ang = body.angvel();

        const position: [number, number, number] = [pos.x, pos.y, pos.z];
        const rotation: [number, number, number, number] = [rot.x, rot.y, rot.z, rot.w];
        const linearVelocity: [number, number, number] = [lin.x, lin.y, lin.z];
        const angularVelocity: [number, number, number] = [ang.x, ang.y, ang.z];

        if (this.isVectorFinite(position) && this.isVectorFinite(rotation) &&
            this.isVectorFinite(linearVelocity) && this.isVectorFinite(angularVelocity)) {
          this.lastValidSnapshots.set(entityId, { position, rotation, linearVelocity, angularVelocity });
        }
      }
    }

    // 2. SIMULATION STEP
    this.world.step();

    // 3. POST-STEP INSPECTION & SELF-HEALING ROLLBACK
    for (const [entityId, body] of this.bodies.entries()) {
      if (body.bodyType() === this.RAPIER.RigidBodyType.Dynamic) {
        const pos = body.translation();
        const rot = body.rotation();
        const lin = body.linvel();
        const ang = body.angvel();

        const isFiniteState =
          Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z) &&
          Number.isFinite(rot.x) && Number.isFinite(rot.y) && Number.isFinite(rot.z) && Number.isFinite(rot.w) &&
          Number.isFinite(lin.x) && Number.isFinite(lin.y) && Number.isFinite(lin.z) &&
          Number.isFinite(ang.x) && Number.isFinite(ang.y) && Number.isFinite(ang.z);

        if (!isFiniteState) {
          const snapshot = this.lastValidSnapshots.get(entityId) || {
            position: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            linearVelocity: [0, 0, 0],
            angularVelocity: [0, 0, 0]
          };

          // Rollback transform & zero velocities
          body.setTranslation({ x: snapshot.position[0], y: snapshot.position[1], z: snapshot.position[2] }, true);
          body.setRotation({ x: snapshot.rotation[0], y: snapshot.rotation[1], z: snapshot.rotation[2], w: snapshot.rotation[3] }, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          body.setAngvel({ x: 0, y: 0, z: 0 }, true);

          // Emit diagnostic notice
          if (this.onDiagnosticNotice) {
            this.onDiagnosticNotice({
              operation: "self_healing_rollback",
              path: `physics.body.${entityId}`,
              source: { issue: "Non-finite numbers (NaN/Infinity) detected post-step" },
              result: { restoredPosition: snapshot.position, velocity: [0, 0, 0] }
            });
          }
        }
      }
    }
  }

  public getVelocity(entityId: string): [number, number, number] | undefined {
    const body = this.bodies.get(entityId);
    if (!body) return undefined;
    const vel = body.linvel();
    if (!Number.isFinite(vel.x) || !Number.isFinite(vel.y) || !Number.isFinite(vel.z)) {
      return [0, 0, 0];
    }
    return [vel.x, vel.y, vel.z];
  }
}
```

#### C. Updated `src/adapters/physics/FrictionMapPhysicsAdapter.ts`
- Delegate `getVelocity(entityId)` and `onDiagnosticNotice` to `this.inner`.

#### D. Updated `src/core/runtime/WorldRuntime.ts` (Dynamic Observable Sync)
```typescript
  public diagnostics: {
    notices: Array<{ operation: string; path: string; source: any; result: any }>;
    parity?: DiagnosticResult;
  } = { notices: [] };

  // Inside WorldRuntime.create():
  // basePhysics.onDiagnosticNotice = (notice) => runtime.diagnostics.notices.push(notice);

  private initializeObservables() {
    if (this.document.observables) {
      for (const obs of this.document.observables) {
        let initialValue: unknown = 0;
        const [entityId, prop] = obs.id.split('.');
        const entity = this.document.entities[entityId];
        if (entity) {
          if (prop === "position") initialValue = entity.transform?.position ?? [0, 0, 0];
          if (prop === "velocity") initialValue = [0, 0, 0];
          if (prop === "mass") {
            const rbCap = entity.capabilities.find(c => c.type === "physics.rigidBody") as any;
            initialValue = rbCap?.massKg ?? 1.0;
          }
        }
        this.observables.register(obs as any, initialValue);
      }
    }
  }

  public step(deltaSeconds: number) {
    if (this.physics) {
      this.physics.step(deltaSeconds);
      
      const allRegistered = this.observables.getAllObservables();
      
      for (const entityId of Object.keys(this.document.entities)) {
        const posObsId = `${entityId}.position`;
        if (allRegistered.has(posObsId)) {
          const transform = this.physics.getTransform(entityId);
          if (transform) {
            try {
              this.observables.set(posObsId, transform.position, "physics");
            } catch (e) {}
          }
        }

        const velObsId = `${entityId}.velocity`;
        if (allRegistered.has(velObsId)) {
          const velocity = this.physics.getVelocity(entityId);
          if (velocity) {
            try {
              this.observables.set(velObsId, velocity, "physics");
            } catch (e) {}
          }
        }
      }
    }
  }
```

---

## 5. Verification Method

### Contract Tests (to be added in test suites)
1. **NaN Invalidation & Self-Healing Contract Test**:
   - Instantiate `RapierPhysicsAdapter` with a dynamic rigid body.
   - Run 1 step to populate initial finite snapshot.
   - Directly inject `NaN` into rigid body translation or linear velocity.
   - Call `adapter.step(1/60)`.
   - Assert `getTransform(id).position` is finite and equals the pre-step snapshot.
   - Assert `getVelocity(id)` equals `[0, 0, 0]`.
   - Assert `onDiagnosticNotice` was called with `operation === "self_healing_rollback"`.

2. **Multi-Entity Dynamic Observable Sync Contract Test**:
   - Construct a `CanonicalWorldDocument` with 2 dynamic entities: `cart-1` and `cart-2`.
   - Register observables `cart-1.position`, `cart-1.velocity`, `cart-2.position`, `cart-2.velocity`.
   - Call `runtime.step(1/60)`.
   - Assert both `cart-1.position` and `cart-2.position` observables are updated in `runtime.observables`.

### Command Verification
- Run `npm test` to verify zero regressions across all 8 existing test suites.
