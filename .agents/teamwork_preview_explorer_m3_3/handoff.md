# Handoff Report: Entity Inspector & Zod Transactions (Milestone 3 / R3)

## 1. Observation
Direct codebase inspection of `src/` revealed the following exact file locations, schemas, and runtime behaviors:

1. **`src/components/EntityInspector.tsx` (Lines 1-442)**:
   - React component inspecting selected entity state via `useAppStore((state) => state.selectedEntityId)` (lines 20-34).
   - Listens to `runtime.commands.subscribe()` for undo/redo state sync (lines 39-44).
   - Renders field editors for `physics.rigidBody`, `physics.collider`, `physics.thruster`, and `physics.spring` capabilities.
   - Dispatches entity patches via `runtime.dispatchCommand({ type: 'entity.update', entityId: entity.id, patch: { capabilities: updatedCaps } })` (lines 65-73).
2. **`src/core/document/schema.ts` (Lines 1-210)**:
   - Defines Zod schemas: `Vector3Schema` (lines 3-7), `QuaternionSchema` (lines 9-17 with nonzero magnitude refinement), `EulerSchema` (lines 19-24), `TransformSchema` (lines 36-40), `CapabilitySchema` (lines 124-132), `EntityDefinitionSchema` (lines 140-146), `WorldDocumentAuthoringSchema` (lines 171-181), and `RegimeSchema` (lines 94-100).
3. **`src/core/document/pipeline.ts` (Lines 1-164)**:
   - `validateWorldDocument(migrated)` parses `WorldDocumentAuthoringSchema` (lines 27-30).
   - `validateSemanticCompatibility(doc)` verifies entity bindings, spring target IDs, dynamic rigid body mass (>0), and collider/rigid body co-presence (lines 32-71).
   - `normalizeWorldDocument(validated)` converts Euler rotations to normalized Quaternions `[x,y,z,w]` and enforces key sorting (lines 73-127).
4. **`src/core/runtime/WorldRuntime.ts` (Lines 263-342)**:
   - `dispatchCommand(command)` validates `WorldCommandSchema.safeParse(command)` (line 264).
   - `handleTransaction` executes `entity.update` commands via `Object.assign(entity, structuredClone(updateCmd.patch))` without re-validating `EntityDefinitionSchema` or `validateSemanticCompatibility` before mutating `this.document`.
5. **`src/ui/store.ts` (Lines 24-43)**:
   - Zustand store holding `selectedEntityId` and `setSelectedEntityId`.
6. **`src/adapters/rendering/WorldRenderer.tsx` (Lines 64-270)**:
   - Mesh pointer handlers currently handle friction painting and angle dragging, but do not set `selectedEntityId` on plain pointer click.
7. **Existing Tests**:
   - `src/components/EntityInspector.test.tsx` (lines 1-209): 8 vitest tests covering placeholder rendering, capability field inputs, mass update dispatch, inline validation error badges, capability hiding, and undo/redo reactive sync.
   - `src/core/document/schema.m3_contract.test.ts` (lines 1-254): Schema contract tests for thruster, spring, and regime metadata.

---

## 2. Logic Chain
1. **Source of Truth Invariant**: AGENTS.md Invariants 1, 6, 7 & 9 state: "The Semantic World Document is the durable source of truth... Every capability has one canonical runtime schema (Zod)... Ambiguous rotations are forbidden... Atomic World Loading/Mutation: document updates must fail gracefully without leaving partial mutations."
2. **Current Vulnerability**: In `EntityInspector.tsx`, edits pass local checks and directly dispatch `entity.update`. In `WorldRuntime.ts`, `entity.update` calls `Object.assign` on the live document. If an invalid patch (e.g. invalid capability shape, bad spring target, invalid quaternion magnitude) is dispatched, `WorldRuntime.document` is mutated without passing through `EntityDefinitionSchema.parse()`, `validateSemanticCompatibility()`, or `normalizeWorldDocument()`.
3. **Required Solution**: Create an atomic transaction helper (`validateAndExecuteEntityUpdate`) that clones the document, applies the patch, runs Zod structural validation, semantic cross-reference checks, and Quaternion normalization before dispatching to `WorldRuntime`. If any step fails, the edit is rejected, an error badge is shown, and `WorldRuntime.document` remains untouched.
4. **UI Expansion Plan**:
   - Add entity selector dropdown in header.
   - Add root transform editor (`position`, `rotation` normalized to Quaternions, `scale`).
   - Add capability lifecycle buttons (Add/Remove capabilities).
   - Add regime selector and regime context display.
   - Hook 3D mesh click in `WorldRenderer.tsx` to set `selectedEntityId`.

---

## 3. Caveats
- **Physics Adapter Sync**: Changing static/dynamic body status or adding new rigid bodies in `EntityInspector` requires `PhysicsAdapter.reconcile(runtime.document)` to recreate physics bodies cleanly.
- **Euler vs Quaternion Editing UI**: While users may type Euler angles in degrees in the UI for convenience, the resulting patch MUST be normalized to a Quaternion `[x,y,z,w]` using Zod `QuaternionSchema` before committing to the canonical document.

---

## 4. Conclusion
The proposed design for `EntityInspector.tsx` and atomic Zod document transactions bridges all gaps:
1. Complete entity selection (scene & dropdown hierarchy sync).
2. Root transform inspection/editing with normalized Quaternions.
3. Capability add/remove lifecycle and capability property editors.
4. Document regime selector.
5. Strict atomic Zod document transactions with clean rollback on validation failure.

Detailed architectural specifications have been documented in `analysis.md`.

---

## 5. Verification Method

### Test Commands
Execute the test suites via terminal:
```bash
# Run EntityInspector unit tests
npx vitest run src/components/EntityInspector.test.tsx

# Run M3 Schema & Document Contract tests
npx vitest run src/core/document/schema.m3_contract.test.ts

# Run all core runtime tests
npx vitest run src/core/runtime/WorldRuntime.test.ts
```

### Files to Inspect
1. `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m3_3/analysis.md`
2. `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m3_3/handoff.md`
3. `src/components/EntityInspector.tsx`
4. `src/core/document/schema.ts`
5. `src/core/document/pipeline.ts`
