# Phase 0 Exploration Report — Learn Magically Multi-Regime Physics & STEAM Game Engine

## 1. Observation

### Workspace & Project Configuration
- **Root Directory**: `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d`
- **`package.json`**:
  - Main dependencies: `@dimforge/rapier3d` (^0.19.3), `@react-three/fiber` (^9.6.1), `@react-three/drei` (^10.7.7), `three` (^0.185.1), `zod` (^4.4.3), `zustand` (^5.0.14), `recharts` (^3.10.1), `lucide-react` (^1.27.0), `katex` (^0.18.1).
  - Dev dependencies: `@testing-library/react` (^16.3.2), `oxlint` (^1.71.0), `typescript` (~6.0.2), `vite` (^8.1.1), `vitest` (^4.1.10).
  - Scripts: `dev` (`vite`), `build` (`tsc -b && vite build`), `lint` (`oxlint`), `preview` (`vite preview`), `test` (`vitest`).
- **`vite.config.ts`**: React plugin `@vitejs/plugin-react` configured for Vite build.
- **`tsconfig.json` & references**: Composite tsconfig referencing `tsconfig.app.json` (target: ES2023, moduleResolution: bundler, strict linting) and `tsconfig.node.json`.

### Schemas and Document Pipeline Analysis
- **Core Document Schemas (`src/core/document/schema.ts`)**:
  - `Vector3Schema`: `z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])` (lines 3-7).
  - `QuaternionSchema`: `z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()]).refine(([x,y,z,w]) => Math.sqrt(x*x+y*y+z*z+w*w) > 1e-8)` (lines 9-17).
  - `EulerSchema`: `{ type: z.literal("euler"), order: z.enum([...]), unit: z.literal("rad"), value: Vector3Schema }` (lines 19-24).
  - `QuaternionRotationSchema`: `{ type: z.literal("quaternion"), value: QuaternionSchema }` (lines 26-29).
  - `RotationSchema`: Discriminated union of `EulerSchema` and `QuaternionRotationSchema` (lines 31-34).
  - `TransformSchema`: `{ position?: Vector3Schema, rotation?: RotationSchema, scale?: Vector3Schema }` (lines 36-40).
  - Capability Schemas (lines 43-100):
    - `VisualMeshCapabilitySchema` (`type: "visual.mesh"`)
    - `RigidBodyCapabilitySchema` (`type: "physics.rigidBody"`)
    - `ColliderCapabilitySchema` (`type: "physics.collider"`)
    - `SurfaceMapCapabilitySchema` (`type: "surface.frictionMap"`)
    - `FlagCapabilitySchema` (`type: z.enum(["hasSurface", "hasVelocity", "hasPosition", "supportsCollision", "movable", "hasMass", "paintableFriction"])`)
    - `CapabilitySchema`: `z.discriminatedUnion("type", [VisualMeshCapabilitySchema, RigidBodyCapabilitySchema, ColliderCapabilitySchema, SurfaceMapCapabilitySchema, FlagCapabilitySchema])`
  - Inferred types: `Vector3`, `Quaternion`, `Transform`, `Capability`, `VisualMeshCapability`, `RigidBodyCapability`, `ColliderCapability`, `EntityDefinition`, `ModuleInstallation`, `ObservableDefinition`, `ValidatedWorldDocument`, `CanonicalWorldDocument` derived via `z.infer`.
- **Command Schemas (`src/core/commands/schema.ts`)**:
  - Discriminated union `WorldCommandSchema` (`z.discriminatedUnion("type", [...])`) covering `entity.create`, `entity.update`, `parameter.set`, `module.install`, `module.uninstall`, `interaction.commit`.
  - Type `WorldCommand = z.infer<typeof WorldCommandSchema>`.
- **Non-Zod Schema Definitions**:
  - `src/core/interactions/schema.ts`: Handwritten TypeScript interfaces (`ObservableReference`, `PropertyReference`, `AffordanceConstraint`, `AffordanceDefinition`, `InteractionDefinition`) using `unknown` and `Record<string, unknown>`.
  - `src/core/modules/schema.ts`: Handwritten TypeScript interfaces (`CapabilityRequirement`, `PresentationDefinition`, `ModuleValidationDefinition`, `ModuleDefinition`).
  - `src/core/observables/schema.ts`: Handwritten TypeScript interfaces (`ObservableContext`, `ObservableDefinition`, `ObservableState`).
- **Atomic Loading Pipeline (`src/core/document/pipeline.ts` & `WorldRuntime.ts`)**:
  - 7-stage loading flow: `migrateWorldDocument` → `validateWorldDocument` → `validateSemanticCompatibility` → `normalizeWorldDocument` → `WorldRuntime.create()` candidate construction → `validateProjectionParity()` → Atomic Swap / Rollback in `replaceWorld()`.
  - Normalization converts Euler rotations into Quaternions and emits `NormalizationNotice` entries.

### Baseline Command Execution Results
- **`npm test -- --run`**:
  - Total test files: 4 passed (`ObservableGraph.test.ts`, `pipeline.test.ts`, `WorldRuntime.test.ts`, `CommandBoundaryCompliance.test.ts`).
  - Total individual tests: 16 passed, 0 failed.
- **`npm run build`**:
  - `tsc -b && vite build` completed in 327ms with zero errors.

---

## 2. Logic Chain

1. **Verification of Invariant 1 (Semantic World Document as Durable Source of Truth)**:
   - *Observation*: `WorldRuntime.ts` operates on `this.document: CanonicalWorldDocument`. All updates (e.g. AI-generated commands, user painting) are dispatched as `WorldCommand` objects via `WorldRuntime.dispatchCommand()`, committed to `CommandBus`, and applied to `this.document`. Physics adapters and renderers update based on canonical document state.
   - *Reasoning*: World state mutations flow strictly through document transactions, fulfilling Invariant 1.

2. **Verification of Invariant 2 & 3 & 4 (Decoupling & Non-Authoritative Presentation/Physics Adapters)**:
   - *Observation*: `WorldRenderer.tsx` renders Three.js objects from document data; `RapierPhysicsAdapter.ts` maps entities to Rapier rigid bodies and colliders. `ObservableGraph.ts` acts as the reactive runtime layer.
   - *Reasoning*: Neither Rapier nor R3F hold authoritative document state; they project physics and graphics independently from the document.

3. **Verification of Invariant 5 (No Undocumented Defaults)**:
   - *Observation*: `pipeline.ts:32-71` checks that dynamic rigid bodies MUST specify `massKg > 0` and colliders MUST have rigid bodies. `RapierPhysicsAdapter.ts:114` throws explicit errors if collider dimensions (`sizeMeters`/`radiusMeters`) are missing.
   - *Reasoning*: Undocumented physics parameters fail validation instead of receiving silent fallback assumptions.

4. **Verification of Invariant 6 & 8 (Zod Schemas, Inferred Types, Discriminated Unions, No Record<string, unknown>)**:
   - *Observation A*: `src/core/document/schema.ts` and `src/core/commands/schema.ts` use Zod schemas and `z.infer` for capabilities and commands, using `z.discriminatedUnion("type", ...)`.
   - *Observation B (Gap / Non-compliance 1)*: `src/core/interactions/schema.ts`, `src/core/modules/schema.ts`, and `src/core/observables/schema.ts` use handwritten TypeScript `interface`s rather than Zod schemas (`z.infer`).
   - *Observation C (Gap / Non-compliance 2)*: `ModuleInstallationSchema` (`schema.ts:121`) uses `z.record(z.string(), z.unknown())` for `configuration`; `WorldDocumentAuthoringSchema` (`schema.ts:144`) uses `z.record(z.string(), z.unknown())` for `metadata`; `EntityUpdateCommandSchema` (`commands/schema.ts:22`) uses `patch: z.record(z.string(), z.unknown())`.
   - *Reasoning*: While core document entity capabilities and commands are Zod-inferred discriminated unions, secondary schemas (interactions, modules, observables) and configuration/metadata fields currently violate Invariant 6 and Invariant 8.

5. **Verification of Invariant 7 (Normalized Quaternions & Unambiguous Transforms)**:
   - *Observation*: `RotationSchema` allows Euler in raw input, but `normalizeWorldDocument()` in `pipeline.ts` explicitly converts all Euler rotations to Quaternions (`eulerToQuaternionXYZ`) and enforces magnitude > 1e-8. `RapierPhysicsAdapter.ts:93-98` throws if canonical document rotation is not a Quaternion.
   - *Reasoning*: Canonical documents entering the runtime are strictly normalized to Quaternions, fulfilling Invariant 7.

6. **Verification of Invariant 9 (Atomic World Loading)**:
   - *Observation*: `replaceWorld()` in `WorldRuntime.ts:458-488` constructs a candidate runtime, validates semantic compatibility and projection parity (`validateProjectionParity()`), and disposes the candidate runtime if any check fails, leaving existing runtime unaffected.
   - *Reasoning*: World initialization operates atomically without leaving half-initialized or corrupted runtime states.

---

## 3. Caveats

1. **Scope Boundary**: Exploration was strictly read-only as required. No modifications were made to `src/` codebase.
2. **Browser Interaction**: `npm test` and `npm run build` were run headlessly in CLI. Playwright visual regression and browser UI interactive testing were not executed during Phase 0 exploration (to be conducted by downstream implementers/testers).
3. **Third-Party API Key**: `GeminiService.ts` contains fallback schema intent parsing when `VITE_GEMINI_API_KEY` is not present in the environment.

---

## 4. Conclusion

- **Baseline System Health**: **EXCELLENT**. All 16 unit tests pass, and the production build compiles cleanly in 327ms without TypeScript or Vite errors.
- **Architectural Invariant Compliance Summary**:
  - Invariant 1 (Semantic World Document Truth): **Compliant**
  - Invariant 2 (Runtime State Decoupling): **Compliant**
  - Invariant 3 (Three.js Presentation Non-Authoritative): **Compliant**
  - Invariant 4 (Rapier Physics Non-Authoritative): **Compliant**
  - Invariant 5 (No Undocumented Physics Defaults): **Compliant**
  - Invariant 6 (Zod Schema Single Source of Truth): **PARTIAL (Gaps Found)**
  - Invariant 7 (Normalized Quaternions): **Compliant**
  - Invariant 8 (No `Record<string, unknown>`): **PARTIAL (Gaps Found)**
  - Invariant 9 (Atomic World Loading): **Compliant**
- **Actionable Takeaway for Future Phases**: Convert handwritten TS interfaces in `interactions/schema.ts`, `modules/schema.ts`, and `observables/schema.ts` to canonical Zod schemas, and replace `z.record(z.string(), z.unknown())` fields with strict Zod unions/schemas.

---

## 5. Verification Method

To verify these findings independently:

1. **Run Unit Tests**:
   ```bash
   npm test -- --run
   ```
   *Expected Result*: 4 test files passed, 16 total tests passed.

2. **Run Production Build**:
   ```bash
   npm run build
   ```
   *Expected Result*: Clean build exit with zero TS or bundler errors.

3. **Inspect Schema Codebase**:
   - View `src/core/document/schema.ts` (Zod schemas for capabilities, transforms, quaternions).
   - View `src/core/interactions/schema.ts`, `src/core/modules/schema.ts`, `src/core/observables/schema.ts` (Handwritten TS interfaces needing Zod conversion).
   - View `src/core/document/pipeline.ts` and `src/core/runtime/WorldRuntime.ts` (Atomic loading pipeline and euler-to-quaternion normalization).
