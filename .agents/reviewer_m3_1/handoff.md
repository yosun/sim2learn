# Milestone 3 Code Review Handoff Report

## Review Summary
**Verdict**: **REQUEST_CHANGES**
**Milestone**: Milestone 3 (R3: Universal Capabilities & Physics Solvers)
**Reviewer**: Reviewer 1 (reviewer_critic)

---

## 1. Observation

### Command Executions & Results
1. **`npx vitest run`**
   - **Result**: FAILED (Exit Code: 1)
   - **Summary**: 17 test files passed, 1 test file failed (3 test failures total).
   - **Verbatim Error Output**:
     ```
     FAIL  src/tests/M3_AdversarialEntityInspectorStress.test.tsx > M3 Adversarial Stress Test Suite: EntityInspector UI, Validation Badges & Transaction Integrity > Category 1: Exhaustive UI Input Validation & Error Badges > blocks negative and zero mass values and renders mass error badge
     AssertionError: expected 10 to be 15 // Object.is equality
     - Expected: 15
     + Received: 10
      ❯ src/tests/M3_AdversarialEntityInspectorStress.test.tsx:120:28

     FAIL  src/tests/M3_AdversarialEntityInspectorStress.test.tsx > Category 2: Atomic Candidate Patch Validation & Rollback > rejects candidate patch targeting a non-existent entity ID
     AssertionError: expected [ 'Entity ghost-entity-999 not found' ] to include 'Entity \'ghost-entity-999\' not found…'
      ❯ src/tests/M3_AdversarialEntityInspectorStress.test.tsx:300:26
     ```

2. **`npm run build` (`tsc -b && vite build`)**
   - **Result**: FAILED (Exit Code: 2)
   - **Verbatim Compiler Errors**:
     ```
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(363,15): error TS2322: Type '{ id: string; type: "physics.thruster"; forceMagnitudeN: number; direction: [number, number, number]; }' is not assignable to type ... Property 'mode' is missing in type '{ id: string; type: "physics.thruster"; forceMagnitudeN: number; direction: [number, number, number]; }' but required in type '{ id: string; type: "physics.thruster"; forceMagnitudeN: number; direction: [number, number, number]; mode: "continuous" | "impulse"; ... }'.
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(391,15): error TS2322: Property 'mode' is missing ...
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(419,15): error TS2322: Property 'mode' is missing ...
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(435,9):  error TS2322: Property 'mode' is missing ...
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(464,15): error TS2322: Property 'mode' is missing ...
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(620,7):  error TS1308: 'await' expressions are only allowed within async functions and at the top levels of modules.
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(726,15): error TS2322: Property 'mode' is missing ...
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(753,15): error TS2322: Property 'mode' is missing ...
     src/tests/M3_AdversarialPhysicsStressTest.test.ts(780,15): error TS2322: Property 'mode' is missing ...
     ```

---

## 2. Logic Chain

### Step 1: Schema Inconsistency in `ThrusterCapabilitySchema` (`src/core/document/schema.ts:198`)
- **Observation**: Line 198 of `src/core/document/schema.ts` defines:
  `mode: z.enum(["continuous", "impulse"]).default("continuous")`
  In contrast, `active` and `controlMode` use `.default(...).optional()` (e.g. `active: z.boolean().default(true).optional()`).
- **Reasoning**: Without `.optional()`, `z.infer<typeof ThrusterCapabilitySchema>` generates a TypeScript type where `mode: "continuous" | "impulse"` is **mandatory** on raw object literals. When document objects or test cases define `physics.thruster` capabilities without explicitly specifying `mode`, TypeScript compiler `tsc -b` fails with `error TS2322`.
- **Deduction**: Adding `.optional()` to `mode` (i.e., `mode: z.enum(["continuous", "impulse"]).default("continuous").optional()`) will allow Zod to supply the default `"continuous"` during parsing while allowing raw TypeScript objects to omit `mode`.

### Step 2: Syntax Error in Stress Test (`src/tests/M3_AdversarialPhysicsStressTest.test.ts:620`)
- **Observation**: Line 620 uses `await adapter2.initialize();` inside test block 3.2.
- **Reasoning**: The enclosing function `it('3.2 Symmetric Double-Spring Capability Force Doubling', ...)` was not declared as an `async` function (or `await` was placed in a non-async callback context), causing `TS1308`.

### Step 3: Spring Solver Coincidence Edge Case (`src/adapters/physics/RapierPhysicsAdapter.ts:325`)
- **Observation**: Line 325 of `RapierPhysicsAdapter.ts` reads:
  `if (L < 1e-8) continue;`
- **Reasoning**: When two bodies coincide (`pA == pB`, $L < 10^{-8}\text{ m}$) but the spring has a positive rest length ($L_0 > 0$), Hooke's Law specifies that a strong repulsive force ($F = k(0 - L_0)$) should push the bodies apart. By executing `continue`, the solver skips force application entirely, leaving coinciding bodies stuck with zero force.
- **Deduction**: While direction vector $\hat{d}$ is singular at $L=0$, skipping force calculation entirely breaks Hooke's Law invariant for $L_0 > 0$. A fallback direction or handling for $L=0$ is required.

### Step 4: UI State & Test Assertion Mismatch (`src/tests/M3_AdversarialEntityInspectorStress.test.tsx`)
- **Observation**: Test `blocks negative and zero mass values and renders mass error badge` failed with `expected 10 to be 15`.
- **Reasoning**: `EntityInspector.tsx` handles mass changes via `handleMassChange`. When a valid input `'15.0'` is entered after an invalid input, state update or document dispatch did not successfully update `runtime.document.entities['entity-alpha']` before test assertion.
- **Observation**: Test `rejects candidate patch targeting a non-existent entity ID` expected `'Entity \'ghost-entity-999\' not found'` with quotes, but received `'Entity ghost-entity-999 not found'`.

---

## 3. Caveats

- **Scope Not Investigated**: Browser visual rendering was not executed directly in this headless automated pass, though source code analysis confirms presentation logic.
- **Assumptions**: The substepping mechanism ($24$ substeps for $\Delta t > 0.011\text{ s}$) in `RapierPhysicsAdapter.ts` successfully preserves energy for harmonic oscillators (drift $<3\%$ over 60 frames in `SolverPrecision.test.ts`).
- **No caveats** regarding structural Zod discriminated unions: `RegimeConfigSchema` and `CapabilitySchema` correctly enforce discriminated unions across all 5 physics regimes and 16 capability types.

---

## 4. Conclusion & Findings

### Verdict: **REQUEST_CHANGES**

### Findings Breakdown

#### Finding 1 [Critical]: TypeScript Build Failures (`npm run build`)
- **Location**: `src/core/document/schema.ts:198` and `src/tests/M3_AdversarialPhysicsStressTest.test.ts:363,620`
- **Why**: `npm run build` fails with 9 TypeScript errors (TS2322 due to non-optional `mode` in `ThrusterCapabilitySchema` and TS1308 due to `await` in non-async test).
- **Fix Suggestion**:
  1. Update `ThrusterCapabilitySchema` in `schema.ts`:
     `mode: z.enum(["continuous", "impulse"]).default("continuous").optional()`
  2. Fix `async` function signature on line 559/620 of `M3_AdversarialPhysicsStressTest.test.ts`.

#### Finding 2 [Major]: Test Suite Failures (`npx vitest run`)
- **Location**: `src/tests/M3_AdversarialEntityInspectorStress.test.tsx:120,300`
- **Why**: 3 tests fail during full test execution.
- **Fix Suggestion**: Fix entity inspector mass update dispatch sync and error message quote format in `M3_AdversarialEntityInspectorStress.test.tsx`.

#### Finding 3 [Major]: Coinciding Endpoint Force Cancellation in Spring Solver
- **Location**: `src/adapters/physics/RapierPhysicsAdapter.ts:325`
- **Why**: `if (L < 1e-8) continue;` ignores rest length compression ($L_0 > 0$) when spring endpoints coincide at distance $L = 0$.
- **Fix Suggestion**: Handle $L < 1e-8$ by checking if $L_0 > 0$, applying a default non-zero displacement vector (e.g. $[0, 1, 0]$ or random unit vector) to exert repulsive Hooke's Law force.

---

## 5. Verification Method

To verify resolution of these findings:

1. **Run TypeScript compilation & production build**:
   ```bash
   npm run build
   ```
   *Expected Output*: Clean build (`tsc -b` and `vite build` complete with exit code 0).

2. **Run Vitest test suite**:
   ```bash
   npx vitest run
   ```
   *Expected Output*: 100% test pass rate across all test files including `M3_AdversarialPhysicsStressTest.test.ts`, `schema.m3_contract.test.ts`, `SolverPrecision.test.ts`, and `M3_AdversarialEntityInspectorStress.test.tsx`.
