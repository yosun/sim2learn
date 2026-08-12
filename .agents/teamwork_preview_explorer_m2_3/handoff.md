# Milestone 2 (R2: Self-Healing Engine Safeguards & 3D Force Vectors) Unit Test Strategy & Specifications

**Agent:** Explorer 3  
**Working Directory:** `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m2_3`  
**Target Milestone:** Milestone 2 (R2: Self-Healing Engine Safeguards & 3D Force Vectors)  
**Date:** 2026-08-01  

---

## 1. Observation

### 1.1 Existing Test Analysis
Examination of `src/core/runtime/WorldRuntime.test.ts`, `src/core/document/pipeline.test.ts`, `src/tests/ObservableGraph.test.ts`, and `src/tests/CommandBoundaryCompliance.test.ts` reveals the following:

1. **`src/core/runtime/WorldRuntime.test.ts`**:
   - Currently covers ambiguous module binding resolution, explicit binding with undo/redo capability, and derived observable calculation (e.g. kinetic energy lens).
   - **Gaps for M2**:
     - No tests for `WorldRuntime.step()` stepping physics or synchronizing observables dynamically across multiple entities.
     - No test coverage for NaN/Infinity state corruption or numeric validation.
     - No test coverage for 1-frame rollback or circuit breaker safeguard tripping.
2. **`src/core/document/pipeline.test.ts`**:
   - Verifies validation, normalization (Euler -> Quaternion conversion), canonical parsing with zero notices, and semantic compatibility enforcement (e.g. missing `massKg` throws).
   - **Gaps for M2**:
     - Pipeline tests do not test dynamic physics snapshot state validation or self-healing rollback behavior during simulation.
3. **Existing `WorldRuntime.step()` limitations**:
   - `WorldRuntime.ts` hardcodes observable updates to `"skateboard-1"`:
     ```ts
     const transform = this.physics.getTransform("skateboard-1");
     const velocity = (this.physics as any).getVelocity?.("skateboard-1");
     ```
   - Does not validate numeric sanity (allows `NaN`/`Infinity` to pass directly into `ObservableGraph`).
   - Retains no pre-step physics state snapshot for rollback.

---

## 2. Logic Chain

### 2.1 Test Architecture & Principles
Milestone 2 introduces two core capabilities:
1. **R2.1 Self-Healing Engine Safeguards**: Detection of numeric corruption (`NaN`, `Infinity`, degenerate quaternions) post-physics step, 1-frame rollback to `lastValidSnapshot`, clearing active forces (`resetForces`), zeroing out velocities upon safeguard trip after 3 consecutive failures (`MAX_CONSECUTIVE_ROLLBACKS`), and emitting diagnostic errors without corrupting the durable `CanonicalWorldDocument` (AGENTS.md Invariant 1).
2. **R2.2 Dynamic Multi-Entity Observable Sync & 3D Force Vectors**: Dynamic iteration over all entities possessing `physics.rigidBody` capability during `step()`, calculation of 3D force vectors ($\vec{v}$, $\vec{F}_{\text{thrust}}$, $\vec{F}_{\text{spring}}$, $\vec{F}_{\text{tension}}$, $\vec{F}_{\text{gravity}}$) using world-space quaternion transformations ($\mathbf{R} \cdot \vec{r}_{\text{local}}$), logarithmic display length clamping ($L_{\text{min}}=0.4\text{m}$, $L_{\text{max}}=3.5\text{m}$), and R3F vector overlay rendering conforming to AGENTS.md Invariant 7.

To ensure comprehensive test coverage and isolation, unit tests for Milestone 2 will be structured across four dedicated test files:
- `src/core/runtime/WorldRuntime.selfhealing.test.ts`
- `src/core/runtime/WorldRuntime.multientity.test.ts`
- `src/adapters/physics/PhysicsAdapter.selfhealing.test.ts`
- `src/components/VectorOverlayRenderer.test.tsx`

---

## 3. Caveats

1. **WASM Physics Mocking vs Real Rapier**:
   - `PhysicsAdapter.selfhealing.test.ts` must test both real `RapierPhysicsAdapter` (or mock WASM calls) and `FrictionMapPhysicsAdapter` wrapper delegation.
   - For `WorldRuntime` tests, a controlled mock `PhysicsAdapter` or deterministic Rapier environment must allow artificial injection of `NaN`/`Infinity` into return values of `getPhysicsState()` or `getTransform()` to simulate WASM numerical explosion.
2. **Quaternion Sanity Checks**:
   - A quaternion `[x, y, z, w]` is invalid if any component is `NaN`/`Infinity` or if norm squared $x^2 + y^2 + z^2 + w^2 < 1e-8$. Tests must verify degenerate quaternions trigger rollback.
3. **Multi-Entity Coherence**:
   - When 1 entity in a 5-entity simulation experiences NaN corruption, ALL entities must roll back to the `lastValidSnapshot` so spatial coherence across the entire world is maintained.

---

## 4. Milestone 2 Complete Unit Test Strategy & Specifications

### 4.1 Suite 1: Self-Healing Engine Safeguards (`WorldRuntime.selfhealing.test.ts`)

#### Test Case 1.1: Single-Frame NaN Position Corruption Recovery (1-Frame Rollback)
- **Goal**: Verify that when `physics.step()` causes an entity position to become `[NaN, 1.0, 0.0]`, `WorldRuntime` detects corruption, rolls back 1 frame, increments `consecutiveRollbacks` to 1, and does not leak `NaN` to `ObservableGraph`.
- **Setup**:
  - Instantiate `WorldRuntime` with standard multi-entity document.
  - Step 1 valid frame ($dt = 1/60$) to capture `lastValidSnapshot` ($p_0 = [0, 1, 0]$).
  - Mock physics adapter to return `position: [NaN, 1.0, 0.0]` on step 2.
- **Action**: Call `runtime.step(1/60)`.
- **Assertions**:
  - `runtime.isSafeguardTripped` is `false`.
  - `runtime.consecutiveRollbacks` equals `1`.
  - Physics adapter `setPhysicsState` was called with snapshot $p_0$.
  - Physics adapter `resetForces` was called for corrupted entity.
  - `runtime.observables.get("skateboard-1.position")` equals `[0, 1, 0]` (valid $p_0$), NOT `NaN`.

#### Test Case 1.2: Infinity Angular Velocity & Linear Velocity Corruption Recovery
- **Goal**: Verify that `Infinity` or `-Infinity` in linear velocity `[Infinity, 0, 0]` or angular velocity `[0, -Infinity, 0]` triggers 1-frame rollback.
- **Assertions**:
  - Physics state is restored to pre-step valid snapshot.
  - `consecutiveRollbacks` increments by 1.
  - Observable graph retains finite velocity vector `[0, 0, 0]`.

#### Test Case 1.3: Degenerate Quaternion Rotation Recovery
- **Goal**: Verify that degenerate quaternion `[0, 0, 0, 0]` or `[NaN, 0, 0, 1]` triggers rollback.
- **Assertions**:
  - Identified as invalid quaternion ($magSq < 1e-8$).
  - Restored to valid pre-step normalized quaternion `[0, 0, 0, 1]`.

#### Test Case 1.4: Consecutive Rollback Reset on Successful Step
- **Goal**: Verify that if a step experiences corruption (`consecutiveRollbacks = 1`) and the next step succeeds with finite physics state, `consecutiveRollbacks` resets to 0.
- **Action**:
  - Frame 1: Valid step. `consecutiveRollbacks = 0`.
  - Frame 2: Injected `NaN`. Rollback occurs. `consecutiveRollbacks = 1`.
  - Frame 3: Mock returns valid finite vectors. Step succeeds.
- **Assertions**:
  - `runtime.consecutiveRollbacks` resets to `0`.
  - `runtime.isSafeguardTripped` is `false`.

#### Test Case 1.5: Circuit Breaker / Safeguard Tripped after 3 Consecutive Rollbacks
- **Goal**: Verify that 3 consecutive corrupted steps trip the safeguard, halt the simulation, zero out velocities, preserve document durability, and emit a diagnostic error notice.
- **Action**:
  - Frame 1: Valid step.
  - Frame 2: Injected `NaN` -> Rollback (count = 1).
  - Frame 3: Injected `NaN` -> Rollback (count = 2).
  - Frame 4: Injected `NaN` -> Safeguard Tripped (count = 3).
- **Assertions**:
  - `runtime.isSafeguardTripped` is `true`.
  - `runtime.isRunning` is `false` (`stop()` called).
  - `runtime.safeguardError` contains detailed error string identifying entity ID and reason.
  - `runtime.diagnostics` contains safeguard error notice.
  - Physics adapter `setPhysicsState` called with zeroed velocities `linearVelocity: [0,0,0]`, `angularVelocity: [0,0,0]`.
  - Canonical document `runtime.document` is untouched and valid.

---

### 4.2 Suite 2: Dynamic Multi-Entity Observable Synchronization (`WorldRuntime.multientity.test.ts`)

#### Test Case 2.1: Dynamic Synchronization across All Physics Entities
- **Goal**: Verify that `WorldRuntime.step()` synchronizes position and velocity observables for ALL entities in `document.entities` with `physics.rigidBody` capability (not just hardcoded `"skateboard-1"`).
- **Setup**:
  - Document with 3 entities: `skateboard-1` (physics), `cart-1` (physics), `marker-flag` (non-physics visual only).
- **Action**: Call `runtime.step(1/60)`.
- **Assertions**:
  - `runtime.observables.get("skateboard-1.position")` updated.
  - `runtime.observables.get("skateboard-1.velocity")` updated.
  - `runtime.observables.get("cart-1.position")` updated.
  - `runtime.observables.get("cart-1.velocity")` updated.
  - No observables created or updated for `marker-flag`.

#### Test Case 2.2: Dynamic Entity Addition at Runtime
- **Goal**: Verify that installing or dispatching a command that adds a new dynamic entity dynamically includes it in subsequent `step()` observable syncs.
- **Action**: Add entity `ball-1` with `physics.rigidBody` capability. Call `runtime.step()`.
- **Assertions**:
  - `runtime.observables.get("ball-1.position")` and `ball-1.velocity` are registered and synced.

#### Test Case 2.3: Multi-Entity Frame Snapshot Parity
- **Goal**: Verify that pre-step snapshot records state for all dynamic entities, and rollback restores state across all dynamic entities simultaneously.
- **Setup**: `skateboard-1` at $[0, 1, 0]$, `cart-1` at $[5, 0, 0]$.
- **Action**: `cart-1` experiences NaN velocity in step 2.
- **Assertions**:
  - Rollback restores BOTH `skateboard-1` and `cart-1` to their exact step 1 positions and velocities.

---

### 4.3 Suite 3: Physics Adapter Self-Healing Interface Contract (`PhysicsAdapter.selfhealing.test.ts`)

#### Test Case 3.1: RapierPhysicsAdapter `getPhysicsState` and `setPhysicsState` Parity
- **Goal**: Verify `getPhysicsState` reads translation, quaternion rotation, linear velocity, and angular velocity, and `setPhysicsState` updates Rapier rigid body with `wakeUp = true`.
- **Setup**: Initialize `RapierPhysicsAdapter` with test document containing rigid body.
- **Action**:
  - Read initial state $S_0$.
  - Modify state to $S_1 = \{\text{position}: [10, 2, -5], \text{rotation}: [0, 0.7071, 0, 0.7071], \text{linvel}: [1, 2, 3], \text{angvel}: [0, 0.5, 0]\}$.
  - Call `adapter.setPhysicsState("skateboard-1", S_1)`.
  - Read `adapter.getPhysicsState("skateboard-1")`.
- **Assertions**:
  - Returned position, rotation quaternion, linear velocity, angular velocity match $S_1$ within $1e-5$ precision.

#### Test Case 3.2: RapierPhysicsAdapter `resetForces`
- **Goal**: Verify `resetForces("skateboard-1")` invokes Rapier rigid body `resetForces(true)` and `resetTorques(true)`.

#### Test Case 3.3: FrictionMapPhysicsAdapter Passthrough Delegation
- **Goal**: Verify `FrictionMapPhysicsAdapter` delegates `getPhysicsState`, `setPhysicsState`, and `resetForces` to `inner` physics adapter without loss or mutation.

---

### 4.4 Suite 4: 3D Vector Calculations & Overlay Component (`VectorOverlayRenderer.test.tsx`)

#### Test Case 4.1: Velocity Vector Calculations ($\vec{v}$)
- **Goal**: Verify velocity vector descriptor calculations: origin at center of mass $\vec{p}$, direction normalized, color cyan (`#00f0ff`).
- **Input**: Entity position $[0, 2, 0]$, velocity $[3, 4, 0]$.
- **Output Descriptor**:
  - `origin`: $[0, 2, 0]$
  - `direction`: $[0.6, 0.8, 0.0]$
  - `rawMagnitude`: $5.0$
  - `color`: `"#00f0ff"`
  - `unit`: `"m/s"`

#### Test Case 4.2: Thruster / Applied Force Quaternion Origin & Direction Math
- **Goal**: Verify local attachment point $\vec{r}_{\text{local}} = [0, 0, -1]$ and thrust direction $\vec{d}_{\text{local}} = [0, 0, 1]$ are transformed into world space via entity quaternion $\mathbf{R}$ (90-degree yaw rotation around Y: $[0, 0.7071, 0, 0.7071]$).
- **Math Verification**:
  - Entity pos: $[0, 0, 0]$.
  - World origin: $\mathbf{R} \cdot [0, 0, -1] = [-1, 0, 0]$.
  - World direction: $\mathbf{R} \cdot [0, 0, 1] = [1, 0, 0]$.
  - Color: Orange-Red (`"#ff4500"`).

#### Test Case 4.3: Spring Force Vector Calculation (Hooke's Law)
- **Goal**: Body A at $[0, 0, 0]$, Body B at $[0, 3, 0]$, rest length $L_0 = 1.0\text{m}$, spring constant $k = 100\text{N/m}$.
- **Math Verification**:
  - Displacement $L = 3.0\text{m}$, $\Delta x = 2.0\text{m}$.
  - Force magnitude $F = 200\text{N}$.
  - Direction towards Body B $[0, 1, 0]$.
  - Color: Bright Lime (`"#32cd32"`).

#### Test Case 4.4: Display Length Logarithmic Scaling & Clamping
- **Formula**: $\text{displayLength}(x) = \text{clamp}(0.4 + 0.8 \cdot \ln(1 + 0.1 \cdot x), 0.4, 3.5)$.
- **Test Matrix**:
  - $x = 0.00001\text{N}$ ($< 1e-4$ threshold): `visible === false`.
  - $x = 1.0\text{N}$: $\text{displayLength} \approx 0.476\text{m}$.
  - $x = 100.0\text{N}$: $\text{displayLength} \approx 2.318\text{m}$.
  - $x = 10000.0\text{N}$: Clamped to $L_{\text{max}} = 3.5\text{m}$.

#### Test Case 4.5: VectorOverlayRenderer R3F Component Mounting & Selection Filter
- **Goal**: Render `VectorOverlayRenderer` with React Three Fiber test container.
- **Assertions**:
  - Renders 3D arrow mesh cylinder shafts and cone heads matching active visible vectors.
  - Hides overlay when Zustand store `showVelocityVectors` is set to `false`.
  - Complies with AGENTS.md Invariant 7 (all quaternions normalized, typed data structures).

---

## 5. Verification Method

To verify the test suite once implemented by implementers:

1. **Run Full Vitest Suite**:
   ```bash
   npm test
   ```
   *Expected Result*: All existing 72 tests plus new M2 test suites (`WorldRuntime.selfhealing.test.ts`, `WorldRuntime.multientity.test.ts`, `PhysicsAdapter.selfhealing.test.ts`, `VectorOverlayRenderer.test.tsx`) pass with 0 errors.

2. **Adversarial / Chaos Injection Test**:
   ```bash
   npx vitest run src/core/runtime/WorldRuntime.selfhealing.test.ts
   ```
   *Expected Result*: 100% pass rate on NaN, Infinity, degenerate quaternion, and circuit breaker tests.

3. **Browser Live Verification**:
   - Run `npm run dev`.
   - Open browser, trigger high-velocity collision or console state edit, verify self-healing banner in UI diagnostics panel without web page crash.
