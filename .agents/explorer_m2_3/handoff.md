# Handoff Report — Milestone 2 (R2 Test & Contract Strategy)

**Author**: Explorer 3 (Test & Contract Strategy Explorer)  
**Date**: 2026-08-01  
**Working Directory**: `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/explorer_m2_3`  
**Target Milestone**: M2 (R2 Self-Healing Safeguards & 3D Force Vectors)

---

## 1. Observation

### 1.1 Baseline Test Suite Execution
Execution of `npm test` passed 100% across all 8 existing test files:
- `src/tests/ObservableGraph.test.ts` (5 tests) — PASSED
- `src/core/document/pipeline.test.ts` (4 tests) — PASSED
- `src/core/runtime/WorldRuntime.test.ts` (3 tests) — PASSED
- `src/tests/CommandBoundaryCompliance.test.ts` (4 tests) — PASSED
- `src/core/ai/GeminiService.test.ts` (14 tests) — PASSED
- `src/core/ai/GeminiService.adversarial.test.ts` (21 tests) — PASSED
- `src/components/AIPromptBar.test.tsx` (7 tests) — PASSED
- `src/tests/M1_AdversarialStressTest.test.tsx` (14 tests) — PASSED
- **Total**: 8 test files, 72 tests passed, 0 failures.

### 1.2 Existing Codebase Observations
1. **WorldRuntime State & Stepping (`src/core/runtime/WorldRuntime.ts`)**:
   - `WorldRuntime.step(deltaSeconds: number)` calls `physics.step(deltaSeconds)` (lines 436–454) and copies updated transforms and velocities to observables (`skateboard-1.position`, `skateboard-1.velocity`).
   - Currently, `WorldRuntime` lacks explicit NaN/Infinity checking or a 1-frame snapshot rollback buffer. If `physics.step()` returns `NaN` (due to zero mass division, extreme forces, or singular collision states), `NaN` values flow directly into `this.observables` and corrupt the simulation graph permanently.
2. **Physics Adapters (`src/adapters/physics/RapierPhysicsAdapter.ts`)**:
   - `RapierPhysicsAdapter.getTransform(entityId)` returns `{ position: [x, y, z], rotation: [x, y, z, w] }`.
   - `RapierPhysicsAdapter.getVelocity(entityId)` returns `[vx, vy, vz]`.
3. **Vector Overlay Presentations (`src/adapters/rendering/WorldRenderer.tsx`)**:
   - `WorldRenderer.tsx` currently contains an internal `VelocityArrow3D` helper (lines 64–98) that uses Three.js `arrowHelper`.
   - Dedicated `VectorOverlayRenderer.tsx` component is planned for M2 to handle dynamic 3D Force (Gravity, Thruster, Spring, Tension) and Velocity vectors with color-coding and scale control.
4. **Architectural Invariants (`AGENTS.md`)**:
   - **Invariant 6**: Every capability has one canonical runtime schema (Zod). Types must be inferred via `z.infer`. No handwritten interfaces that can drift.
   - **Invariant 9**: Atomic World Loading & Self-Healing: The pipeline should never partially initialize a world. If runtime physics state degrades into NaN/Infinity, it must rollback and leave the previous valid runtime intact.

---

## 2. Logic Chain

### 2.1 Reasoning for NaN/Infinity Detection & 1-Frame Rollback in `WorldRuntime`
1. **Source of Physics Non-Determinism & Corruption**: Numerical integration in physics engines can produce `NaN` or `±Infinity` when division by zero occurs or forces exceed numerical range.
2. **Self-Healing Requirement**:
   - Before calling `this.physics.step(dt)`, `WorldRuntime` must create a lightweight snapshot (`StateSnapshot`) of entity transforms, body linear/angular velocities, and active observables.
   - Post-step validation: Check all position vectors `[x, y, z]`, velocity vectors `[vx, vy, vz]`, and rotation quaternions `[x, y, z, w]`.
   - Validation Rule: `isValidNumber(v) = typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v)`.
   - If ANY entity property contains invalid numbers:
     1. Abort state update to `ObservableGraph`.
     2. Revert physics body translations and velocities in `PhysicsAdapter` back to the pre-step snapshot.
     3. Emit a `SelfHealingEvent` (`type: "rollback"`, `entityId`, `corruptedProperty`, `reason`).
     4. Log diagnostic warning on `WorldRuntime.diagnostics`.
3. **Verification via Unit Tests**:
   - `WorldRuntime.test.ts` must simulate corrupted physics output (via mock adapter or direct velocity injection) and assert that position/velocity do not become `NaN`, previous valid state is restored, and diagnostic event is emitted.

### 2.2 Reasoning for `VectorOverlayRenderer.test.tsx` Contract & Component Specifications
1. **Presentation Layer Parity (Invariant 3 & 6)**:
   - Presentation definitions in `ModuleDefinition` (e.g. `lens.velocityVector` or `physics.thruster`) declare 3D vector arrows.
   - `VectorOverlayRenderer` must accept a canonical Zod schema for presentation config or derive settings directly from registered observables.
2. **Mathematical Correctness**:
   - Vector magnitude: $M = \sqrt{x^2 + y^2 + z^2}$.
   - Direction: $\hat{u} = \vec{v} / M$ (if $M \ge \epsilon$, where $\epsilon = 0.01$). If $M < \epsilon$, arrow is hidden (`visible = false`).
   - Arrow length: $L = M \times \text{scaleFactor}$.
3. **Test Strategy for Component/Contract Tests**:
   - Use Vitest + `@testing-library/react` (with JSDOM environment) and mocked `@react-three/fiber` frame cycle (`useFrame`) / Three.js `ArrowHelper` objects.
   - Assert correct instantiation, direction calculation, magnitude scaling, visibility toggling on zero vector, color assignment, and cleanup on module uninstallation.

---

## 3. Caveats

1. **Rapier Physics WASM in Vitest JSDOM**:
   - Rapier initializes asynchronously via WebAssembly (`RAPIER.init()`). Unit tests in `WorldRuntime.test.ts` testing NaN rollback should either await `RapierPhysicsAdapter.initialize()` or use a mock `PhysicsAdapter` to reliably simulate NaN responses without relying on WebAssembly edge cases.
2. **React Three Fiber Rendering in JSDOM Environment**:
   - JSDOM does not have a real WebGL context. Component tests for `VectorOverlayRenderer.test.tsx` must mock `@react-three/fiber`'s `useFrame` hook or test the visual vector calculation logic directly to avoid canvas context initialization errors.
3. **Multi-Entity Atomic Rollback**:
   - When one entity in a world corrupts to `NaN`, ALL entities in the world snapshot must roll back to maintain temporal synchronization across the world runtime.

---

## 4. Conclusion & Detailed Test Specifications

Below are the exact test specifications, assertions, and mock structures to be implemented by Worker in Milestone 2.

### 4.1 Specification A: Self-Healing Tests (`src/core/runtime/WorldRuntime.test.ts`)

#### Schema & Interface Contracts
```ts
export interface SelfHealingEvent {
  type: "rollback";
  entityId: string;
  corruptedProperty: "position" | "velocity" | "rotation" | "force";
  corruptedValue: unknown;
  frameTimestamp: number;
  reason: string;
}
```

#### Test Cases & Assertions for `WorldRuntime.test.ts`
1. **`detects NaN velocity after step and rolls back 1 frame to valid position and velocity`**:
   - **Setup**: Create `WorldRuntime` instance with `skateboard-1` positioned at `[0, 1, 0]`, velocity `[2, 0, 0]`.
   - **Action**: Inject mock `PhysicsAdapter` that returns `[NaN, 0, 0]` velocity on `step()`. Execute `runtime.step(1/60)`.
   - **Assertions**:
     - `runtime.observables.get("skateboard-1.velocity")` equals previous frame `[2, 0, 0]` (NOT `[NaN, 0, 0]`).
     - `runtime.observables.get("skateboard-1.position")` equals previous frame `[0, 1, 0]`.
2. **`detects Infinity position after step and restores previous valid state`**:
   - **Setup**: Rigid body at `[5, 2, 0]`.
   - **Action**: Physics step outputs position `[Infinity, 2, 0]`.
   - **Assertions**:
     - State rolls back to `[5, 2, 0]`.
     - `runtime.step()` returns cleanly without throwing uncaught exception.
3. **`detects NaN force / impulse during command execution and prevents corruption`**:
   - **Setup**: Entity with thruster capability.
   - **Action**: Dispatch command or update applying force `[100, NaN, 0]`.
   - **Assertions**:
     - Step validation catches invalid force input.
     - State is preserved; command execution is rejected or rolled back.
4. **`emits diagnostic event when self-healing rollback triggers`**:
   - **Setup**: Subscribe listener `const events: SelfHealingEvent[] = []; runtime.on('rollback', e => events.push(e));`.
   - **Action**: Trigger NaN velocity step.
   - **Assertions**:
     - `events.length` equals 1.
     - `events[0].corruptedProperty` equals `"velocity"`.
     - `events[0].entityId` equals `"skateboard-1"`.
5. **`resumes normal simulation stepping on subsequent valid frame after rollback`**:
   - **Setup**: Step 1 (valid) -> Step 2 (NaN, rolls back to Step 1) -> Step 3 (valid velocity `[3, 0, 0]`).
   - **Assertions**:
     - Step 3 advances position correctly from Step 1 baseline (`position = [0 + 3 * (1/60), 1, 0]`).
     - Physics simulation continues smoothly without permanent halt.
6. **`performs atomic multi-entity rollback when a single entity corrupts`**:
   - **Setup**: World with 2 entities (`entity-A` at `[0,0,0]`, `entity-B` at `[10,0,0]`).
   - **Action**: `entity-A` moves to `[1,0,0]`, `entity-B` outputs `[NaN, 0, 0]`.
   - **Assertions**:
     - Both `entity-A` and `entity-B` roll back to pre-step positions (`[0,0,0]` and `[10,0,0]`).

---

### 4.2 Specification B: Vector Overlay Component Tests (`src/components/VectorOverlayRenderer.test.tsx`)

#### Zod Canonical Schema (`src/core/document/schema.ts` or `VectorOverlayRenderer.tsx`)
```ts
import { z } from 'zod';

export const VectorOverlayConfigSchema = z.object({
  entityId: z.string(),
  vectorType: z.enum(["velocity", "force.gravity", "force.thruster", "force.spring", "force.tension"]),
  sourceObservable: z.string(),
  color: z.string(), // Hex string e.g. "#00d2ff"
  scaleFactor: z.number().default(0.2),
  epsilonThreshold: z.number().default(0.01)
});

export type VectorOverlayConfig = z.infer<typeof VectorOverlayConfigSchema>;
```

#### Test Cases & Assertions for `VectorOverlayRenderer.test.tsx`
1. **`renders zero arrow objects when velocity vector magnitude is below epsilon threshold (< 0.01)`**:
   - **Setup**: Observable `skateboard-1.velocity` set to `[0.001, 0, 0]`.
   - **Action**: Render `<VectorOverlayRenderer runtime={runtime} />` and trigger frame update.
   - **Assertions**:
     - Arrow helper visibility property is `false` (or arrow element is unmounted / zero length).
2. **`calculates correct direction vector (normalized) and magnitude scaling for non-zero velocity`**:
   - **Setup**: Observable `skateboard-1.velocity` set to `[3, 4, 0]` (magnitude = 5.0).
   - **Action**: Run frame step with `scaleFactor = 0.2`.
   - **Assertions**:
     - Calculated direction vector is `[0.6, 0.8, 0.0]`.
     - Calculated arrow length is `5.0 * 0.2 = 1.0`.
3. **`updates arrow position, direction, and length dynamically per frame step`**:
   - **Setup**: Frame 1: velocity `[3, 0, 0]`, entity position `[0, 1, 0]`. Frame 2: velocity `[0, 5, 0]`, entity position `[1, 2, 0]`.
   - **Action**: Invoke `useFrame` callback for Frame 1, then Frame 2.
   - **Assertions**:
     - Frame 1: origin `[0, 1, 0]`, direction `[1, 0, 0]`, length `0.6`.
     - Frame 2: origin `[1, 2, 0]`, direction `[0, 1, 0]`, length `1.0`.
4. **`renders multiple distinct vector overlays (velocity cyan, force orange) for entities with active capabilities`**:
   - **Setup**: Entity with velocity observable `[0, 5, 0]` and gravity force observable `[0, -9.81, 0]`.
   - **Action**: Render `VectorOverlayRenderer`.
   - **Assertions**:
     - Velocity arrow color is Cyan (`#00d2ff`).
     - Force arrow color is Orange/Red (`#ff5500`).
5. **`handles entity uninstallation or missing observables gracefully without crashes`**:
   - **Setup**: Uninstall `lens.velocityVector` module mid-simulation.
   - **Action**: Execute frame update.
   - **Assertions**:
     - Vector overlay cleanly unmounts / clears rendered arrows without throwing null reference errors.

---

## 5. Verification Method

To verify these test specifications once implemented:

1. **Run Full Vitest Suite**:
   ```bash
   npm test
   ```
   *Expected Result*: All 8 baseline test files + 2 new test files (`src/core/runtime/WorldRuntime.test.ts` expanded & `src/components/VectorOverlayRenderer.test.tsx` created) pass with 100% success.

2. **Run Targeted Test Execution**:
   ```bash
   npx vitest run src/core/runtime/WorldRuntime.test.ts
   npx vitest run src/components/VectorOverlayRenderer.test.tsx
   ```

3. **Check TypeScript Build & Compliance**:
   ```bash
   npm run build
   ```
   *Expected Result*: `tsc -b` passes with zero errors, confirming Zod `z.infer` type parity (Invariant 6).
