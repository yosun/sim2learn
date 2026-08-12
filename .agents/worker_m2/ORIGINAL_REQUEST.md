## 2026-08-01T17:10:50Z
You are the Worker for Milestone 2 (R2: Self-Healing Engine Safeguards & 3D Force Vectors) of the Learn Magically Physics Engine project at /Users/mbp16_2022_m1max/MyTests/gemini-test-3d.
Your working directory is: /Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/worker_m2/

MANDATORY INTEGRITY WARNING:
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A Forensic Auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

Context and Design Specs:
Read the design specifications authored by the M2 Explorers:
- `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/explorer_m2_1/handoff.md` (Self-Healing Runtime & PhysicsAdapter Specs)
- `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/explorer_m2_2/handoff.md` (3D Vector Overlay Renderer Specs)
- `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m2_3/handoff.md` (Test Specifications)

Your Tasks:
1. Extend `PhysicsAdapter.ts`, `RapierPhysicsAdapter.ts`, and `FrictionMapPhysicsAdapter.ts`:
   - Add `getPhysicsState(entityId)`, `setPhysicsState(entityId, state)`, and `resetForces(entityId)` methods.
   - Ensure `RapierPhysicsAdapter` sets translation, quaternion rotation, linvel, angvel, and resets forces/torques with `wakeUp = true`.
   - Ensure `FrictionMapPhysicsAdapter` delegates cleanly to `inner`.
2. Refactor `WorldRuntime.ts`:
   - Implement finite number & quaternion validators (`isValidVector3`, `isValidQuaternion`, `validateEntityPhysicsState`).
   - Refactor `WorldRuntime.step(dt)`:
     - Pre-step: capture `lastValidSnapshot` for all entities with `physics.rigidBody`.
     - Execute `this.physics.step(dt)`.
     - Post-step: validate numeric validity across ALL dynamic physical entities (eliminating hardcoded `"skateboard-1"` lookup).
     - If non-finite values (`NaN`, `Infinity`, `-Infinity`, degenerate quaternions) detected:
       - 1-frame rollback to `lastValidSnapshot`, call `resetForces()`, log diagnostic notice to `runtime.diagnostics`.
       - If 3 consecutive rollbacks occur (`MAX_CONSECUTIVE_ROLLBACKS = 3`), trip safeguard (`isSafeguardTripped = true`), stop runtime, zero out velocities, log diagnostic error (`safeguardError`), and preserve runtime state cleanly.
     - Dynamically sync position and velocity observables for ALL active physical entities into `ObservableGraph`.
3. Implement `src/components/VectorOverlayRenderer.tsx`:
   - R3F presentation overlay component rendering dynamic 3D Force (thrusters, springs, gravity, tension) and Velocity vector arrows anchored to entities in world space.
   - Logarithmic/clamped length model ($L_{\text{min}} = 0.4\text{m}$, $L_{\text{max}} = 3.5\text{m}$).
   - World-space transformations using `THREE.Vector3` and normalized `THREE.Quaternion` adhering to Invariant 7.
   - Update `src/ui/store.ts` (add `showVectors`, `toggleShowVectors`) and `WorldRenderer.tsx` / `NotebookUI.tsx`.
4. Create test files and verify:
   - `src/core/runtime/WorldRuntime.selfhealing.test.ts`
   - `src/core/runtime/WorldRuntime.multientity.test.ts`
   - `src/components/VectorOverlayRenderer.test.tsx`
   - Run `npm test -- --run` to verify 100% test pass.
   - Run `npm run build` (`tsc -b && vite build`) to verify zero build/type errors.
5. Write your implementation handoff report to `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/worker_m2/handoff.md` with build & test output, and send a message back to the orchestrator (236a1923-6cb9-4754-a01c-5d9d36a677cb).
