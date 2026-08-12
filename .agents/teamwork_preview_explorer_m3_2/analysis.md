# Architectural Analysis & Design: Multi-Regime Schema Declarations & Adapter Integration (Milestone 3 / R3)

**Author:** Explorer 2 (Milestone 3)  
**Target Milestone:** R3 — Universal Capabilities, Multi-Regime Schemas & Entity Inspector  
**Date:** 2026-08-01  

---

## 1. Executive Summary & Codebase Audit Findings

### 1.1 Existing State in Codebase
During our audit of `src/core/document/schema.ts`, `src/core/document/pipeline.ts`, `src/adapters/physics/RapierPhysicsAdapter.ts`, `src/adapters/rendering/WorldRenderer.tsx`, and `src/core/runtime/WorldRuntime.ts`, we made the following observations:

1. **Flat String Enum for Regimes**: Regimes are currently declared as a flat string enum:
   ```typescript
   export const RegimeSchema = z.enum([
     "macroscopic.mechanics",
     "electromagnetism",
     "chemistry.molecular",
     "quantum.mechanics",
     "relativity"
   ]);
   ```
2. **Untyped Metadata Violation**: World documents allow `metadata: z.record(z.string(), z.unknown()).optional()`. This violates **AGENTS.md Invariant 8**:
   > *"No `Record<string, unknown>` may be used for canonical capability data. Use exhaustive discriminated unions."*
3. **Missing Canonical Regime Data Structures**: There are currently no Zod schemas defining physical constants or environment parameters for non-macroscopic regimes (e.g. Coulomb forces, magnetic vectors, Planck's constant, Lennard-Jones parameters, speed of light, Lorentz threshold).
4. **Adapter Capability Processing**: Runtime adapters like `RapierPhysicsAdapter` and `WorldRenderer` use `assertNever(cap)` exhaustiveness checks on capability discriminated unions, but do not yet handle regime configuration objects or regime-specific capabilities.

### 1.2 Architectural Objectives
To satisfy the spatial notebook invariants and deliver R3 requirements:
1. **Define Strict Zod Discriminated Unions** (`RegimeConfigSchema`) for all 5 physics regimes without `Record<string, unknown>`.
2. **Define Entity-Level Capabilities** for regime physics attributes (charge, molecular bonds, wave packets, relativistic frames).
3. **Integrate with Document Migration & Normalization Pipeline** (`pipeline.ts`) to transparently upgrade legacy string regimes and untyped metadata into canonical `RegimeConfig` objects.
4. **Implement Exhaustiveness (`assertNever`)** for regime configurations in runtime solvers and adapters.
5. **Establish Contract Test Suite** covering validation, migration, and adapter parity.

---

## 2. Multi-Regime Zod Declarations (`RegimeConfigSchema`)

### 2.1 Regime Identifier Enum & Aliasing
We maintain `RegimeTypeSchema` for canonical regime identifiers, supporting backwards compatibility for legacy `"chemistry.molecular"` via pipeline migration to `"chemistry.molecular_dynamics"`:

```typescript
export const RegimeTypeSchema = z.enum([
  "macroscopic.mechanics",
  "electromagnetism",
  "chemistry.molecular_dynamics",
  "quantum.mechanics",
  "relativity"
]);
export type RegimeType = z.infer<typeof RegimeTypeSchema>;
```

### 2.2 Individual Regime Configuration Zod Schemas

#### 1. `macroscopic.mechanics` (`MacroscopicMechanicsRegimeSchema`)
Handles classical rigid-body dynamics, macro gravity, surface friction, air drag, and coefficient of restitution defaults.
```typescript
export const MacroscopicMechanicsRegimeSchema = z.object({
  type: z.literal("macroscopic.mechanics"),
  gravity: Vector3Schema.default([0, -9.81, 0]),
  defaultFrictionCoefficient: z.number().min(0, "Friction coefficient must be non-negative").max(10).default(0.3),
  airResistanceCoefficient: z.number().min(0, "Air resistance coefficient must be non-negative").default(0.0),
  defaultRestitution: z.number().min(0, "Restitution must be non-negative").max(1, "Restitution cannot exceed 1").default(0.5)
});
export type MacroscopicMechanicsRegime = z.infer<typeof MacroscopicMechanicsRegimeSchema>;
```

#### 2. `electromagnetism` (`ElectromagnetismRegimeSchema`)
Handles electrostatic Coulomb interactions, background magnetic/electric field vectors, and charge force calculations.
```typescript
export const ElectromagnetismRegimeSchema = z.object({
  type: z.literal("electromagnetism"),
  coulombConstant: z.number().positive("Coulomb constant must be positive").default(8.9875517923e9), // N m^2 / C^2
  vacuumPermittivity: z.number().positive("Vacuum permittivity must be positive").default(8.8541878128e-12), // F / m
  magneticFieldVector: Vector3Schema.default([0, 0, 0]), // Tesla [Bx, By, Bz]
  electricFieldVector: Vector3Schema.default([0, 0, 0]), // V / m [Ex, Ey, Ez]
  coulombForcesEnabled: z.boolean().default(true)
});
export type ElectromagnetismRegime = z.infer<typeof ElectromagnetismRegimeSchema>;
```

#### 3. `chemistry.molecular_dynamics` (`ChemistryMolecularDynamicsRegimeSchema`)
Handles interatomic potentials, Lennard-Jones (12-6) parameters, temperature ensemble settings, and explicit molecular bonds.
```typescript
export const LennardJonesParamsSchema = z.object({
  epsilonJoule: z.number().positive("Epsilon (potential depth) must be positive"),
  sigmaMeters: z.number().positive("Sigma (particle diameter) must be positive"),
  cutoffMeters: z.number().positive("Cutoff distance must be positive")
});

export const ChemistryMolecularDynamicsRegimeSchema = z.object({
  type: z.literal("chemistry.molecular_dynamics"),
  temperatureKelvin: z.number().min(0, "Absolute temperature cannot be negative").default(298.15),
  lennardJones: LennardJonesParamsSchema.default({
    epsilonJoule: 1.65e-21,  // ~10 kJ/mol (argon/typical non-bonded pair)
    sigmaMeters: 3.4e-10,     // 3.4 Angstroms
    cutoffMeters: 8.5e-10     // 2.5 * sigma
  }),
  boltzmannConstant: z.number().positive().default(1.380649e-23) // J / K
});
export type ChemistryMolecularDynamicsRegime = z.infer<typeof ChemistryMolecularDynamicsRegimeSchema>;
```

#### 4. `quantum.mechanics` (`QuantumMechanicsRegimeSchema`)
Handles wave packet propagation, quantized energy levels, hbar scaling, and probability density spatial grids.
```typescript
export const QuantumMechanicsRegimeSchema = z.object({
  type: z.literal("quantum.mechanics"),
  planckConstant: z.number().positive("Planck constant must be positive").default(6.62607015e-34), // J s
  reducedPlanckConstant: z.number().positive("Reduced Planck constant must be positive").default(1.054571817e-34), // J s
  probabilityDensityGridResolution: z.tuple([
    z.number().int().positive(),
    z.number().int().positive(),
    z.number().int().positive()
  ]).default([32, 32, 32]),
  defaultEnergyLevel: z.number().nonnegative("Energy level index must be non-negative").default(0),
  energyLevels: z.array(z.number().finite()).default([0.5, 1.5, 2.5]) // Harmonic oscillator ground/excited states in units of ħω
});
export type QuantumMechanicsRegime = z.infer<typeof QuantumMechanicsRegimeSchema>;
```

#### 5. `relativity` (`RelativityRegimeSchema`)
Handles high-velocity relativistic kinematics, Lorentz factor calculations ($\gamma = 1/\sqrt{1 - v^2/c^2}$), speed of light limits, and spacetime metrics.
```typescript
export const SpacetimeMetricSchema = z.object({
  metricType: z.enum(["minkowski", "schwarzschild", "kerr"]).default("minkowski"),
  massScaleKg: z.number().nonnegative().optional() // Mass of central body for Schwarzschild/Kerr
});

export const RelativityRegimeSchema = z.object({
  type: z.literal("relativity"),
  speedOfLight: z.number().positive("Speed of light must be positive").default(299792458), // m/s
  lorentzFactorThreshold: z.number().gte(1, "Lorentz factor threshold must be >= 1").default(1.0001),
  spacetimeMetric: SpacetimeMetricSchema.default({ metricType: "minkowski" }),
  gravitationalConstant: z.number().positive().default(6.67430e-11) // m^3 / (kg s^2)
});
export type RelativityRegime = z.infer<typeof RelativityRegimeSchema>;
```

### 2.3 Master Regime Discriminated Union
```typescript
export const RegimeConfigSchema = z.discriminatedUnion("type", [
  MacroscopicMechanicsRegimeSchema,
  ElectromagnetismRegimeSchema,
  ChemistryMolecularDynamicsRegimeSchema,
  QuantumMechanicsRegimeSchema,
  RelativityRegimeSchema
]);

export type RegimeConfig = z.infer<typeof RegimeConfigSchema>;
```

---

## 3. Entity-Level Capabilities for Multi-Regime Physics

To complement world-level regime configuration, physical entities within multi-regime worlds require strict Zod capability schemas:

```typescript
export const ElectricChargeCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("electromagnetism.charge"),
  chargeCoulombs: z.number().finite("Charge in Coulombs must be finite"),
  isPointCharge: z.boolean().default(true),
  localTransform: TransformSchema.optional()
});

export const MolecularBondCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("chemistry.molecularBond"),
  targetEntityId: z.string(),
  bondOrder: z.enum(["single", "double", "triple", "aromatic"]).default("single"),
  equilibriumDistanceMeters: z.number().positive("Equilibrium distance must be positive"),
  bondStiffness: z.number().positive("Bond stiffness must be positive")
});

export const LennardJonesParticleCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("chemistry.ljParticle"),
  epsilonJoule: z.number().positive(),
  sigmaMeters: z.number().positive()
});

export const QuantumWavePacketCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("quantum.wavePacket"),
  centerPosition: Vector3Schema,
  momentumVector: Vector3Schema,
  widthMeters: z.number().positive("Wave packet width must be positive"),
  energyLevels: z.array(z.number().nonnegative()).default([0]),
  probabilityDensityThreshold: z.number().min(0).max(1).default(0.05)
});

export const RelativisticFrameCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("relativity.frame"),
  properTimeSeconds: z.number().nonnegative().default(0),
  restMassKg: z.number().positive("Rest mass must be positive"),
  fourVelocity: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional()
});
```

### 3.1 Updated Master `CapabilitySchema` Discriminated Union
```typescript
export const CapabilitySchema = z.discriminatedUnion("type", [
  VisualMeshCapabilitySchema,
  RigidBodyCapabilitySchema,
  ColliderCapabilitySchema,
  SurfaceMapCapabilitySchema,
  FlagCapabilitySchema,
  ThrusterCapabilitySchema,
  SpringCapabilitySchema,
  ElectricChargeCapabilitySchema,
  MolecularBondCapabilitySchema,
  LennardJonesParticleCapabilitySchema,
  QuantumWavePacketCapabilitySchema,
  RelativisticFrameCapabilitySchema
]);
```

---

## 4. Document Migration & Pipeline Normalization

### 4.1 Schema Update in `WorldDocumentAuthoringSchema` & `CanonicalWorldDocumentSchema`
In `src/core/document/schema.ts`, we update document schema definitions:

```typescript
export const WorldDocumentAuthoringSchema = z.object({
  schemaVersion: z.string(),
  id: z.string(),
  name: z.string(),
  version: z.number(),
  regime: z.union([RegimeTypeSchema, z.literal("chemistry.molecular")]).optional(),
  regimeConfig: RegimeConfigSchema.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  entities: z.record(z.string(), EntityDefinitionSchema),
  observables: z.array(ObservableDefinitionSchema).optional(),
  installedModules: z.array(ModuleInstallationSchema).optional()
});

export const CanonicalWorldDocumentSchema = WorldDocumentAuthoringSchema.extend({
  regimeConfig: RegimeConfigSchema
});
```

### 4.2 Pipeline Logic Updates in `src/core/document/pipeline.ts`

1. **`migrateWorldDocument(raw: RawWorldDocument)`**:
   - Converts legacy `regime: "chemistry.molecular"` string to `"chemistry.molecular_dynamics"`.
   - Upgrades legacy string regime declarations into structured default `regimeConfig` objects.
2. **`normalizeWorldDocument(validated: ValidatedWorldDocument)`**:
   - If `regimeConfig` is omitted but `regime` (string) is supplied, expands `regime` string into default canonical `RegimeConfig` object using `RegimeConfigSchema.parse({ type: regime })`.
   - If neither is provided, defaults `regimeConfig` to `{ type: "macroscopic.mechanics", gravity: [0, -9.81, 0], ... }`.
   - Ensures `canonical.regimeConfig` is fully parsed and validated against `RegimeConfigSchema`.

---

## 5. Runtime Adapters & `assertNever` Exhaustiveness

### 5.1 Regime Solver Dispatching in Physics Adapters
When `WorldRuntime` or a physics adapter initializes or steps a simulation, it processes `document.regimeConfig`:

```typescript
function assertNever(value: never): never {
  throw new Error(`Unhandled discriminated union case: ${JSON.stringify(value)}`);
}

export function processRegimePhysics(config: RegimeConfig, deltaSeconds: number): void {
  switch (config.type) {
    case "macroscopic.mechanics":
      // Standard Rapier gravity & contact solver
      break;
    case "electromagnetism":
      // Apply pairwise Coulomb force solver F = k_c * q1 * q2 / r^2 * r_hat + q(v x B)
      break;
    case "chemistry.molecular_dynamics":
      // Apply 12-6 Lennard-Jones interatomic force solver F_LJ = 24*eps/r * (2*(sig/r)^12 - (sig/r)^6) * r_hat
      break;
    case "quantum.mechanics":
      // Evaluate wave packet time evolution |Psi(t)|^2 and grid probability density updates
      break;
    case "relativity":
      // Apply Lorentz gamma factor relativistic momentum scaling p = gamma * m * v
      break;
    default:
      assertNever(config);
  }
}
```

### 5.2 Exhaustiveness in `RapierPhysicsAdapter.ts` and `WorldRenderer.tsx`
With the new capability types added to `CapabilitySchema`, both `RapierPhysicsAdapter.reconcile` and `WorldRenderer.tsx` `SemanticEntityView` switch statements are updated to handle all regime capabilities explicitly:

#### In `RapierPhysicsAdapter.ts`:
```typescript
switch (cap.type) {
  case "visual.mesh":
  case "hasSurface":
  case "hasVelocity":
  case "hasPosition":
  case "supportsCollision":
  case "movable":
  case "hasMass":
  case "paintableFriction":
  case "surface.frictionMap":
  case "physics.thruster":
  case "physics.spring":
  case "electromagnetism.charge":
  case "chemistry.molecularBond":
  case "chemistry.ljParticle":
  case "quantum.wavePacket":
  case "relativity.frame":
    break;
  default:
    assertNever(cap);
}
```

#### In `WorldRenderer.tsx`:
```typescript
switch (cap.type) {
  case "physics.rigidBody":
  case "physics.collider":
  case "hasSurface":
  case "hasVelocity":
  case "hasPosition":
  case "supportsCollision":
  case "movable":
  case "hasMass":
  case "paintableFriction":
  case "physics.thruster":
  case "physics.spring":
  case "electromagnetism.charge":
  case "chemistry.molecularBond":
  case "chemistry.ljParticle":
  case "quantum.wavePacket":
  case "relativity.frame":
    break;
  default:
    assertNever(cap);
}
```

---

## 6. Contract Testing Strategy

To ensure zero regression and 100% compliance with Spatial Notebook invariants, contract tests must cover:

1. **Schema Validation Contract Tests** (`src/core/document/schema.m3_contract.test.ts`):
   - Validates parsing of each of the 5 `RegimeConfigSchema` types with custom and default parameters.
   - Rejects invalid values (negative speed of light, negative temperature, Lorentz factor < 1, non-finite charges, invalid wave packet widths).
   - Validates entity capabilities (`electromagnetism.charge`, `chemistry.molecularBond`, etc.) within `CapabilitySchema`.
2. **Migration & Pipeline Contract Tests** (`src/core/document/pipeline.m3_regimes.test.ts`):
   - Test upgrading legacy `"chemistry.molecular"` string to `"chemistry.molecular_dynamics"` config.
   - Test auto-expansion of shorthand regime strings into canonical `RegimeConfig` objects.
   - Verify `CanonicalWorldDocumentSchema` requirement for `regimeConfig`.
3. **Adapter Parity & Exhaustiveness Contract Tests**:
   - Verify `assertNever` prevents missing capability handling across all registered regimes.

---

## 7. Actionable Implementation Checklist for Implementer

1. **`src/core/document/schema.ts`**:
   - Add `MacroscopicMechanicsRegimeSchema`, `ElectromagnetismRegimeSchema`, `ChemistryMolecularDynamicsRegimeSchema`, `QuantumMechanicsRegimeSchema`, `RelativityRegimeSchema`.
   - Create `RegimeConfigSchema = z.discriminatedUnion("type", [...])`.
   - Add entity capability schemas (`ElectricChargeCapabilitySchema`, `MolecularBondCapabilitySchema`, `LennardJonesParticleCapabilitySchema`, `QuantumWavePacketCapabilitySchema`, `RelativisticFrameCapabilitySchema`).
   - Add new capabilities to `CapabilitySchema`.
   - Update `WorldDocumentAuthoringSchema` and `CanonicalWorldDocumentSchema`.
2. **`src/core/document/pipeline.ts`**:
   - Update `migrateWorldDocument` to convert `"chemistry.molecular"` to `"chemistry.molecular_dynamics"`.
   - Update `normalizeWorldDocument` to expand string regimes or missing regime configs into canonical `RegimeConfig` objects.
3. **`src/adapters/physics/RapierPhysicsAdapter.ts`**:
   - Add cases for new regime capabilities to `reconcile` switch statement to ensure `assertNever(cap)` passes cleanly.
   - Add regime config handling / gravity sync from `document.regimeConfig`.
4. **`src/adapters/rendering/WorldRenderer.tsx`**:
   - Add cases for new regime capabilities to `SemanticEntityView` switch statement to ensure `assertNever(cap)` passes cleanly.
5. **Contract Tests**:
   - Update `src/core/document/schema.m3_contract.test.ts` with tests for all 5 regime schemas, migration, and exhaustiveness.

