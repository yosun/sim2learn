# Implementation Plan — Milestone 2 (R2)

## 1. Verify PhysicsAdapter Enhancements
- `PhysicsAdapter.ts`, `RapierPhysicsAdapter.ts`, `FrictionMapPhysicsAdapter.ts` already contain `getPhysicsState`, `setPhysicsState`, and `resetForces`.
- Verify full compliance and create `PhysicsAdapter.selfhealing.test.ts`.

## 2. Refactor `WorldRuntime.ts`
- Implement `isValidVector3`, `isValidQuaternion`, `validateEntityPhysicsState`.
- Add snapshot capturing (`capturePhysicsSnapshot`), post-step validation (`validateCurrentPhysicsState`), 1-frame rollback (`rollbackToSnapshot`), circuit breaker safeguard (`tripSafeguard`), and dynamic multi-entity observable synchronization (`syncPhysicsToObservables`).
- Support consecutive rollback counter (`consecutiveRollbacks`), max limit (`MAX_CONSECUTIVE_ROLLBACKS = 3`), safeguard flag (`isSafeguardTripped`), safeguard error (`safeguardError`), and self-healing log entries (`selfHealingEvents`, `diagnostics.notices`).

## 3. Implement 3D Vector Overlay Renderer
- Create `src/components/VectorOverlayRenderer.tsx` with logarithmic length scaling ($L_{\text{min}}=0.4\text{m}$, $L_{\text{max}}=3.5\text{m}$), vector color coding, proportional 3D cylinder shaft + cone head geometry, and strict quaternion math.
- Update `src/ui/store.ts` with `showVectors`, `setShowVectors`, `toggleShowVectors`.
- Integrate `VectorOverlayRenderer` in `WorldRenderer.tsx`.
- Add UI controls in `NotebookUI.tsx`.

## 4. Test Suite & Verification
- Create `src/core/runtime/WorldRuntime.selfhealing.test.ts`.
- Create `src/core/runtime/WorldRuntime.multientity.test.ts`.
- Create `src/components/VectorOverlayRenderer.test.tsx`.
- Create `src/adapters/physics/PhysicsAdapter.selfhealing.test.ts`.
- Execute `npm test -- --run` and `npm run build`.

## 5. Report & Handoff
- Write complete handoff report to `.agents/worker_m2/handoff.md`.
- Send message to parent orchestrator.
