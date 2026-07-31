# Definition of Done

Features are not "done" simply because unit tests pass or the code compiles. 

Before considering a feature complete, you MUST satisfy this checklist:

## 1. Schema Validation
- [ ] Every capability is strictly defined by a Zod schema.
- [ ] TypeScript types are derived from Zod `z.infer`. No manual `interface` duplication.
- [ ] No `unknown` or untyped `Record<string, unknown>` payloads exist in capabilities.

## 2. Adapter Contracts
- [ ] The feature is completely adapter-agnostic in the schema.
- [ ] Adapters handle the capability explicitly. Unhandled capabilities trigger an `assertNever` or explicit error.
- [ ] No adapter silently guesses transforms, shapes, units, or capability names.

## 3. Testing (Automated)
- [ ] Unit tests pass for normalization, migration, and strict schema validation.
- [ ] The feature is covered by an automated Playwright Browser Test.
- [ ] Invalid configurations trigger predictable failures without breaking existing runtimes.
- [ ] Runtimes reconstruct transactionally and deterministically.

## 4. Testing (Manual Visual Inspection)
- [ ] You have launched the dev server (`npm run dev`).
- [ ] You have manually opened the browser.
- [ ] The scene renders visually correctly (no missing meshes or misaligned objects).
- [ ] You have successfully interacted with Play, Reset, Undo, and Redo.
- [ ] The Diagnostics Panel reports zero unresolved contracts.
- [ ] You have verified no uncaught errors or warnings are dumped to the browser console.

**Only when all items are checked may you mark a task as completed in your task checklist.**
