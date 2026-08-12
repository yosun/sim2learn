## 2026-08-01T23:11:15Z
You are the Worker for Milestone 3 (R3: Universal Capabilities, Multi-Regime Schema Declarations & Entity Inspector).
Your working directory is: /Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_worker_m3/

MANDATORY INTEGRITY WARNING:
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A Forensic Auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

TASK SCOPE:
Implement Milestone 3 (R3) according to the design and specifications provided by Explorers 1, 2, and 3 in:
- Explorer 1 Report: /Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m3_1/handoff.md
- Explorer 2 Report: /Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m3_2/handoff.md
- Explorer 3 Report: /Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m3_3/handoff.md

SPECIFIC DELIVERABLES:
1. `physics.thruster` & `physics.spring` Schemas and Solvers:
   - Implement `physics.thruster` Zod schema (magnitude, direction vector, offset/anchor, active state, continuous/impulse mode, toggle/hold control, activation key).
   - Implement `physics.spring` Zod schema (target entity ID / point, stiffness k > 0, damping c >= 0, restLengthMeters, anchor points).
   - Update `RapierPhysicsAdapter.ts` solver: apply thruster force/impulse at anchor, apply Hooke's Law spring forces F = -k*(L - L0) - c*v_rel equal & opposite to Body A and Body B (or target point).
   - Fix mass initialization: set `body.setAdditionalMass(rbCap.massKg, true)` when `rbCap.massKg > 0` for dynamic bodies without colliders.
2. Multi-Regime Schemas & Adapter Integration:
   - Implement `RegimeConfigSchema` discriminated union for `macroscopic.mechanics`, `electromagnetism`, `chemistry.molecular_dynamics`, `quantum.mechanics`, `relativity` with strict Zod types (no `Record<string, unknown>`).
   - Add entity capabilities (`electromagnetism.charge`, `chemistry.molecularBond`, `chemistry.ljParticle`, `quantum.wavePacket`, `relativity.frame`) to `CapabilitySchema`.
   - Update `RapierPhysicsAdapter.ts` and `WorldRenderer.tsx` with explicit `assertNever` exhaustiveness checks for all capabilities and regime configs.
   - Update `pipeline.ts` for regime string-to-config normalization and migration of legacy `"chemistry.molecular"` to `"chemistry.molecular_dynamics"`.
3. `EntityInspector.tsx` & Atomic Zod Transactions:
   - Implement `EntityInspector.tsx` UI with entity selection, transform editor (Euler-to-Quaternion normalized), capability editor (add/remove/edit capability parameters), and regime configuration selector.
   - Implement `validateAndExecuteEntityUpdate` atomic Zod transaction logic: candidate document cloning -> Zod parse -> semantic check -> normalization -> commit to `WorldRuntime`. Clean rollback with inline error state on failure.
4. Unit & Contract Tests:
   - Implement contract tests in `src/core/document/schema.m3_contract.test.ts`.
   - Implement component/transaction unit tests in `src/components/EntityInspector.test.tsx`.
   - Execute `npx vitest run` and `npm run build` (`tsc -b && vite build`) to verify 100% test pass and zero TS/build errors.

Document your commands and test results in `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_worker_m3/handoff.md` and notify parent orchestrator via send_message when complete.
