# Spatial Notebook Agent Instructions

**ALL AGENTS MUST READ THIS FILE BEFORE MODIFYING THE PROJECT.**

The Spatial Notebook is an AI-native educational platform where interactive, executable 3D worlds are defined by declarative data documents, not just raw code.

## Absolute Architectural Invariants
1. **The Semantic World Document is the durable source of truth.** 
2. Runtime physics state, Three.js objects, React state, and authored state are strictly separate.
3. **Three.js and React Three Fiber are non-authoritative presentation layers.** They merely render projections of the world state.
4. **Rapier is a non-authoritative runtime adapter.** It merely simulates physics derived from the document.
5. **No adapter may infer undocumented field meanings.** Missing physically meaningful values must fail validation unless the schema explicitly identifies a documented default.
6. **Every capability has one canonical runtime schema (Zod).** Runtime TypeScript types MUST be inferred from these schemas using `z.infer`. Never use handwritten TS interfaces that can drift.
7. **Ambiguous rotations, units, shapes, and transforms are forbidden.** For example, never represent rotation as an unlabelled number array. All accepted authoring rotations must be normalized to Quaternions before the document enters the runtime.
8. **No `Record<string, unknown>` may be used for canonical capability data.** Use exhaustive discriminated unions.
9. **Atomic World Loading:** The pipeline should never partially initialize a world. If a world load fails (schema error, adapter error), it must rollback and leave the previous valid runtime intact.

## Testing & Completion Requirements
Every new capability requires:
1. Zod schema validation.
2. Adapter projections (with `assertNever` exhaustiveness checks).
3. Contract tests (migration, validation, projection parity).

Every new module requires:
1. Install, uninstall, reconstruction, and Playwright browser tests.

**CRITICAL REQUIREMENT:** 
No feature may be reported complete until it works in the running browser without console errors. 
Do not report success from test output alone. You MUST launch the browser, inspect the golden world visually, exercise all interactions (Play, Reset, Install, Undo, Redo), and verify correct behavior in the live environment.

## Documentation References
Before modifying specific systems, refer to:
- `docs/architecture.md`: Ownership model and pipeline.
- `docs/world-format.md`: Schema rules, document stages, and migration.
- `docs/capability-contracts.md`: Specific rules for physics and rendering capabilities.
- `docs/definition-of-done.md`: Checklist for completing features.
