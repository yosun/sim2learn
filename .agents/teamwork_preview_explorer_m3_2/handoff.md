# Handoff Report: Multi-Regime Schema Declarations & Adapter Integration (Milestone 3 / R3)

**Agent:** Explorer 2  
**Working Directory:** `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m3_2/`  
**Parent Conversation ID:** `3d40ffa1-05c9-4439-907c-e693a8d324d6`  

---

## 1. Observation

Direct observations from codebase inspection:

1. **Current Regime Type Declaration (`src/core/document/schema.ts:94-100`)**:
   ```typescript
   export const RegimeSchema = z.enum([
     "macroscopic.mechanics",
     "electromagnetism",
     "chemistry.molecular",
     "quantum.mechanics",
     "relativity"
   ]);
   ```
   The regime declaration is a basic string enum without structured Zod property definitions for regime-specific physics parameters.

2. **World Document Metadata Schema (`src/core/document/schema.ts:177`)**:
   ```typescript
   metadata: z.record(z.string(), z.unknown()).optional(),
   ```
   Allowing `z.record(z.string(), z.unknown())` for regime attributes violates AGENTS.md Invariant 8 ("No `Record<string, unknown>` may be used for canonical capability data. Use exhaustive discriminated unions.").

3. **Adapter Exhaustiveness Checks (`src/adapters/physics/RapierPhysicsAdapter.ts:95-110`, `src/adapters/rendering/WorldRenderer.tsx:167-181`)**:
   Both adapters use `assertNever(cap)` inside switch statements iterating over `entity.capabilities`. Adding any new capabilities to `CapabilitySchema` requires adding explicit cases to both switch statements to maintain zero TypeScript errors.

4. **Pipeline Processing (`src/core/document/pipeline.ts:22-30`, `73-127`)**:
   Currently `migrateWorldDocument` returns raw input, and `normalizeWorldDocument` converts Euler rotations to Quaternions but does not yet handle regime string to `RegimeConfig` expansion or backward compatibility mapping for `"chemistry.molecular"` $\rightarrow$ `"chemistry.molecular_dynamics"`.

5. **Existing Contract Test Baseline (`src/core/document/schema.m3_contract.test.ts:203-252`)**:
   Existing schema tests check `RegimeSchema` strings and basic world document parsing, providing a direct base for expanding multi-regime schema contract tests.

---

## 2. Logic Chain

1. **From Observation 1 & 2 $\rightarrow$ Step A**: Flat string enums and untyped metadata violate the core invariant that declarative world documents must serve as the single, strongly-typed source of truth. Therefore, regime configurations must be expressed as a strict Zod discriminated union (`RegimeConfigSchema`) keyed on `type`.
2. **From Step A & Task Prompt Requirements $\rightarrow$ Step B**: The five canonical regimes require concrete, typed properties:
   - `macroscopic.mechanics`: gravity vector, friction coefficient, air resistance, restitution.
   - `electromagnetism`: Coulomb constant, vacuum permittivity, magnetic & electric field vectors.
   - `chemistry.molecular_dynamics`: temperature in Kelvin, Lennard-Jones (12-6) parameters ($\epsilon$, $\sigma$, cutoff), Boltzmann constant, plus alias mapping for legacy `"chemistry.molecular"`.
   - `quantum.mechanics`: Planck constant, reduced hbar, probability density 3D grid resolution, energy level arrays.
   - `relativity`: speed of light $c$, Lorentz threshold $\gamma$, spacetime metric (Minkowski, Schwarzschild, Kerr), gravitational constant $G$.
3. **From Step B & Entity Physical Properties $\rightarrow$ Step C**: In addition to world-level regime parameters, physical entities in multi-regime worlds require corresponding Zod capabilities (`electromagnetism.charge`, `chemistry.molecularBond`, `chemistry.ljParticle`, `quantum.wavePacket`, `relativity.frame`) added to `CapabilitySchema`.
4. **From Observation 3 & Step C $\rightarrow$ Step D**: Adding new capability schemas to `CapabilitySchema` will cause `assertNever(cap)` in `RapierPhysicsAdapter.ts` and `WorldRenderer.tsx` to fail at compile time unless explicit case branches are added for each capability. Similarly, runtime regime solvers require `assertNever(regimeConfig)` on `RegimeConfigSchema`.
5. **From Observation 4 & Step D $\rightarrow$ Step E**: Updating `pipeline.ts` ensures that shorthand regime strings (e.g. `regime: "macroscopic.mechanics"`) in authored documents are automatically expanded into fully populated `RegimeConfig` objects during normalization, guaranteeing that `CanonicalWorldDocument` always has a valid, non-optional `regimeConfig`.

---

## 3. Caveats

1. **Solver Implementation Scope**: This investigation defines the Zod schemas, pipeline normalization, and adapter exhaustiveness contracts for multi-regime declarations. Full numerical physics solvers for quantum wave packet PDE integration or general relativistic geodesic integration are out of scope for schema declaration and can be implemented in specialized solver modules.
2. **Backwards Compatibility**: Existing golden world documents (e.g. `skateboard.world.json`) specify `regime` as optional or rely on `core.gravity` module. Normalization defaults to `macroscopic.mechanics` to preserve 100% backward compatibility for all existing test worlds.

---

## 4. Conclusion

We have completed the architectural investigation and design for Multi-Regime Schema Declarations & Adapter Integration (Milestone 3 / R3). 

Key Deliverables Designed:
- **`RegimeConfigSchema`**: A Zod discriminated union covering all 5 physics regimes (`macroscopic.mechanics`, `electromagnetism`, `chemistry.molecular_dynamics`, `quantum.mechanics`, `relativity`) with strict bounds and defaults.
- **Entity Capabilities**: Discriminated Zod capability schemas for regime-specific physical attributes (`electromagnetism.charge`, `chemistry.molecularBond`, `chemistry.ljParticle`, `quantum.wavePacket`, `relativity.frame`).
- **Adapter Integration**: `assertNever` exhaustiveness check updates in `RapierPhysicsAdapter.ts` and `WorldRenderer.tsx`.
- **Pipeline Normalization**: Transparent expansion of shorthand regime strings and migration of legacy regime names.
- **Contract Tests**: Test specifications for schema validation, document migration, and exhaustiveness checks.

Full details and Zod code listings are written to `.agents/teamwork_preview_explorer_m3_2/analysis.md`.

---

## 5. Verification Method

To verify the design once implemented:

1. **Schema & Migration Contract Tests**:
   Execute the contract test suite using Vitest:
   ```bash
   npx vitest run src/core/document/schema.m3_contract.test.ts
   npx vitest run src/core/document/pipeline.test.ts
   ```
   *Expected Result*: All schema parsing, regime discrimination, invalid parameter rejection, and migration tests pass with 0 errors.

2. **Full Test Suite & Build Verification**:
   ```bash
   npx vitest run
   npm run build
   ```
   *Expected Result*: TypeScript compilation passes with zero type errors (confirming `assertNever` exhaustiveness on all capabilities and regime configs).

3. **Invalidation Conditions**:
   - Any use of `Record<string, unknown>` for canonical regime data.
   - Any missing `case` branch in `RapierPhysicsAdapter.ts` or `WorldRenderer.tsx` causing `assertNever` runtime exceptions or TypeScript compilation failures.
