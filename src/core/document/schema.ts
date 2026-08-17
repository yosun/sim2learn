import { z } from 'zod';

export const Vector3Schema = z.tuple([
  z.number().finite(),
  z.number().finite(),
  z.number().finite()
]);

export const QuaternionSchema = z.tuple([
  z.number().finite(),
  z.number().finite(),
  z.number().finite(),
  z.number().finite()
]).refine(
  ([x, y, z, w]) => Math.sqrt(x * x + y * y + z * z + w * w) > 1e-8,
  "Quaternion magnitude must be nonzero"
);

export const EulerSchema = z.object({
  type: z.literal("euler"),
  order: z.enum(["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"]),
  unit: z.literal("rad"),
  value: Vector3Schema
});

export const QuaternionRotationSchema = z.object({
  type: z.literal("quaternion"),
  value: QuaternionSchema
});

export const RotationSchema = z.discriminatedUnion("type", [
  EulerSchema,
  QuaternionRotationSchema
]);

export const TransformSchema = z.object({
  position: Vector3Schema.optional(),
  rotation: RotationSchema.optional(),
  scale: Vector3Schema.optional()
});

// Explicit Capability definitions
export const VisualMeshCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("visual.mesh"),
  localTransform: TransformSchema.optional(),
  shape: z.object({
    type: z.enum(["box", "sphere", "cylinder"]),
    sizeMeters: Vector3Schema.optional(),
    radiusMeters: z.number().optional()
  }),
  color: z.string().optional(),
  opacity: z.number().min(0).max(1).optional(),
  wireframe: z.boolean().optional()
});

export const RigidBodyCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.rigidBody"),
  localTransform: TransformSchema.optional(),
  isStatic: z.boolean(),
  massKg: z.number().optional(),
  gravityScale: z.number().optional(),
  linearVelocity: Vector3Schema.optional(),
  angularVelocity: Vector3Schema.optional()
});

export const ColliderCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.collider"),
  localTransform: TransformSchema.optional(),
  shape: z.object({
    type: z.enum(["box", "sphere", "cylinder"]),
    sizeMeters: Vector3Schema.optional(),
    radiusMeters: z.number().optional()
  }),
  restitution: z.number().optional(),
  friction: z.number().optional()
});

export const SurfaceMapCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("surface.frictionMap"),
  localTransform: TransformSchema.optional(),
  resolution: z.tuple([z.number(), z.number()]).optional(), // e.g. [width, height]
  data: z.array(z.number()).optional(), // flattened 2D array of friction values
  defaultFriction: z.number().optional(),
  textureDataUrl: z.string().optional()
});

export type SurfaceMapCapability = z.infer<typeof SurfaceMapCapabilitySchema>;

// For things like hasSurface, movable, supportsCollision which have no data payload
export const FlagCapabilitySchema = z.object({
  id: z.string(),
  type: z.enum(["hasSurface", "hasVelocity", "hasPosition", "supportsCollision", "movable", "hasMass", "paintableFriction"])
});

// Multi-Regime Type Schema
export const RegimeTypeSchema = z.enum([
  "macroscopic.mechanics",
  "electromagnetism",
  "chemistry.molecular_dynamics",
  "quantum.mechanics",
  "relativity"
]);
export type RegimeType = z.infer<typeof RegimeTypeSchema>;

// Legacy RegimeSchema alias for backwards compatibility
export const RegimeSchema = z.union([RegimeTypeSchema, z.literal("chemistry.molecular")]);
export type Regime = z.infer<typeof RegimeSchema>;

// 1. Macroscopic Mechanics Regime
export const MacroscopicMechanicsRegimeSchema = z.object({
  type: z.literal("macroscopic.mechanics"),
  gravity: Vector3Schema.default([0, -9.81, 0]),
  defaultFrictionCoefficient: z.number().min(0, "Friction coefficient must be non-negative").max(10).default(0.3),
  airResistanceCoefficient: z.number().min(0, "Air resistance coefficient must be non-negative").default(0.0),
  defaultRestitution: z.number().min(0, "Restitution must be non-negative").max(1, "Restitution cannot exceed 1").default(0.5)
});
export type MacroscopicMechanicsRegime = z.infer<typeof MacroscopicMechanicsRegimeSchema>;

// 2. Electromagnetism Regime
export const ElectromagnetismRegimeSchema = z.object({
  type: z.literal("electromagnetism"),
  coulombConstant: z.number().positive("Coulomb constant must be positive").default(8.9875517923e9),
  vacuumPermittivity: z.number().positive("Vacuum permittivity must be positive").default(8.8541878128e-12),
  magneticFieldVector: Vector3Schema.default([0, 0, 0]),
  electricFieldVector: Vector3Schema.default([0, 0, 0]),
  coulombForcesEnabled: z.boolean().default(true)
});
export type ElectromagnetismRegime = z.infer<typeof ElectromagnetismRegimeSchema>;

// 3. Chemistry Molecular Dynamics Regime
export const LennardJonesParamsSchema = z.object({
  epsilonJoule: z.number().positive("Epsilon must be positive"),
  sigmaMeters: z.number().positive("Sigma must be positive"),
  cutoffMeters: z.number().positive("Cutoff distance must be positive")
});

export const ChemistryMolecularDynamicsRegimeSchema = z.object({
  type: z.literal("chemistry.molecular_dynamics"),
  temperatureKelvin: z.number().min(0, "Absolute temperature cannot be negative").default(298.15),
  lennardJones: LennardJonesParamsSchema.default({
    epsilonJoule: 1.65e-21,
    sigmaMeters: 3.4e-10,
    cutoffMeters: 8.5e-10
  }),
  boltzmannConstant: z.number().positive().default(1.380649e-23)
});
export type ChemistryMolecularDynamicsRegime = z.infer<typeof ChemistryMolecularDynamicsRegimeSchema>;

// 4. Quantum Mechanics Regime
export const QuantumMechanicsRegimeSchema = z.object({
  type: z.literal("quantum.mechanics"),
  planckConstant: z.number().positive("Planck constant must be positive").default(6.62607015e-34),
  reducedPlanckConstant: z.number().positive("Reduced Planck constant must be positive").default(1.054571817e-34),
  probabilityDensityGridResolution: z.tuple([
    z.number().int().positive(),
    z.number().int().positive(),
    z.number().int().positive()
  ]).default([32, 32, 32]),
  defaultEnergyLevel: z.number().nonnegative("Energy level index must be non-negative").default(0),
  energyLevels: z.array(z.number().finite()).default([0.5, 1.5, 2.5])
});
export type QuantumMechanicsRegime = z.infer<typeof QuantumMechanicsRegimeSchema>;

// 5. Relativity Regime
export const SpacetimeMetricSchema = z.object({
  metricType: z.enum(["minkowski", "schwarzschild", "kerr"]).default("minkowski"),
  massScaleKg: z.number().nonnegative().optional()
});

export const RelativityRegimeSchema = z.object({
  type: z.literal("relativity"),
  speedOfLight: z.number().positive("Speed of light must be positive").default(299792458),
  lorentzFactorThreshold: z.number().gte(1, "Lorentz factor threshold must be >= 1").default(1.0001),
  spacetimeMetric: SpacetimeMetricSchema.default({ metricType: "minkowski" }),
  gravitationalConstant: z.number().positive().default(6.67430e-11)
});
export type RelativityRegime = z.infer<typeof RelativityRegimeSchema>;

// Regime Configuration Discriminated Union
export const RegimeConfigSchema = z.discriminatedUnion("type", [
  MacroscopicMechanicsRegimeSchema,
  ElectromagnetismRegimeSchema,
  ChemistryMolecularDynamicsRegimeSchema,
  QuantumMechanicsRegimeSchema,
  RelativityRegimeSchema
]);
export type RegimeConfig = z.infer<typeof RegimeConfigSchema>;

// Thruster Capability Schema
export const ThrusterCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.thruster"),
  forceMagnitudeN: z.number().min(0, "Force magnitude must be non-negative"),
  direction: Vector3Schema.refine(
    ([x, y, z]) => Math.sqrt(x * x + y * y + z * z) > 1e-8,
    "Direction vector must be non-zero"
  ),
  active: z.boolean().default(true).optional(),
  mode: z.enum(["continuous", "impulse"]).default("continuous").optional(),
  controlMode: z.enum(["toggle", "hold"]).default("hold").optional(),
  activationKey: z.string().optional(),
  localTransform: TransformSchema.optional()
});
export type ThrusterCapability = z.infer<typeof ThrusterCapabilitySchema>;

// Spring Capability Schema
export const SpringCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.spring"),
  targetEntityId: z.string().optional(),
  targetPoint: Vector3Schema.optional(),
  stiffness: z.number().gt(0, "Stiffness must be positive"),
  damping: z.number().min(0, "Damping must be non-negative"),
  restLengthMeters: z.number().min(0, "Rest length must be non-negative"),
  connectedAnchorPoint: Vector3Schema.optional(),
  targetAnchorPoint: Vector3Schema.optional(),
  localTransform: TransformSchema.optional()
}).refine(
  (data) => data.targetEntityId !== undefined || data.targetPoint !== undefined,
  "Spring capability must specify either targetEntityId or targetPoint"
);
export type SpringCapability = z.infer<typeof SpringCapabilitySchema>;

// Multi-Regime Entity Capabilities
export const ElectricChargeCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("electromagnetism.charge"),
  chargeCoulombs: z.number().finite("Charge in Coulombs must be finite"),
  isPointCharge: z.boolean().default(true),
  localTransform: TransformSchema.optional()
});
export type ElectricChargeCapability = z.infer<typeof ElectricChargeCapabilitySchema>;

export const MolecularBondCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("chemistry.molecularBond"),
  targetEntityId: z.string(),
  bondOrder: z.enum(["single", "double", "triple", "aromatic"]).default("single"),
  equilibriumDistanceMeters: z.number().positive("Equilibrium distance must be positive"),
  bondStiffness: z.number().positive("Bond stiffness must be positive")
});
export type MolecularBondCapability = z.infer<typeof MolecularBondCapabilitySchema>;

export const LennardJonesParticleCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("chemistry.ljParticle"),
  epsilonJoule: z.number().positive("Epsilon must be positive"),
  sigmaMeters: z.number().positive("Sigma must be positive")
});
export type LennardJonesParticleCapability = z.infer<typeof LennardJonesParticleCapabilitySchema>;

export const QuantumWavePacketCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("quantum.wavePacket"),
  centerPosition: Vector3Schema,
  momentumVector: Vector3Schema,
  widthMeters: z.number().positive("Wave packet width must be positive"),
  energyLevels: z.array(z.number().nonnegative()).default([0]),
  probabilityDensityThreshold: z.number().min(0).max(1).default(0.05)
});
export type QuantumWavePacketCapability = z.infer<typeof QuantumWavePacketCapabilitySchema>;

export const RelativisticFrameCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("relativity.frame"),
  properTimeSeconds: z.number().nonnegative().default(0),
  restMassKg: z.number().positive("Rest mass must be positive"),
  fourVelocity: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional()
});
export type RelativisticFrameCapability = z.infer<typeof RelativisticFrameCapabilitySchema>;

// Joint Capability Schema
export const JointCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.joint"),
  jointType: z.enum(["fixed", "revolute", "spherical", "prismatic"]).default("fixed"),
  targetEntityId: z.string(),
  localAnchor: Vector3Schema.optional(),
  targetAnchor: Vector3Schema.optional(),
  axis: Vector3Schema.optional(),
  targetAxis: Vector3Schema.optional()
});
export type JointCapability = z.infer<typeof JointCapabilitySchema>;

// Logic Rules Capability Schema
export const KeyDownTriggerSchema = z.object({
  type: z.literal("input.keyDown"),
  key: z.string()
});
export const KeyPressTriggerSchema = z.object({
  type: z.literal("input.keyPress"),
  key: z.string()
});
export const CollisionTriggerSchema = z.object({
  type: z.literal("physics.collision"),
  targetEntityId: z.string().optional()
});
export const RuleTriggerSchema = z.discriminatedUnion("type", [
  KeyDownTriggerSchema,
  KeyPressTriggerSchema,
  CollisionTriggerSchema
]);
export type RuleTrigger = z.infer<typeof RuleTriggerSchema>;

export const ApplyForceActionSchema = z.object({
  type: z.literal("physics.applyForce"),
  vector: Vector3Schema,
  isLocal: z.boolean().default(false).optional()
});
export const ApplyImpulseActionSchema = z.object({
  type: z.literal("physics.applyImpulse"),
  vector: Vector3Schema,
  isLocal: z.boolean().default(false).optional()
});
export const SetVelocityActionSchema = z.object({
  type: z.literal("physics.setVelocity"),
  vector: Vector3Schema
});
export const RuleActionSchema = z.discriminatedUnion("type", [
  ApplyForceActionSchema,
  ApplyImpulseActionSchema,
  SetVelocityActionSchema
]);
export type RuleAction = z.infer<typeof RuleActionSchema>;

export const LogicRuleSchema = z.object({
  trigger: RuleTriggerSchema,
  action: RuleActionSchema
});
export type LogicRule = z.infer<typeof LogicRuleSchema>;

export const LogicRulesCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("logic.rules"),
  rules: z.array(LogicRuleSchema)
});
export type LogicRulesCapability = z.infer<typeof LogicRulesCapabilitySchema>;

export const ForceFieldCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.forceField"),
  targetEntityId: z.string().optional(),
  forceExpression: z.object({
    x: z.string().default("0"),
    y: z.string().default("0"),
    z: z.string().default("0")
  }),
  isLocal: z.boolean().default(false).optional()
});
export const VisualTrajectoryTrailCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("visual.trajectoryTrail"),
  sourceObservable: z.string().optional(),
  historySeconds: z.number().default(8).optional(),
  color: z.string().optional()
});
export type VisualTrajectoryTrailCapability = z.infer<typeof VisualTrajectoryTrailCapabilitySchema>;

export const VisualMeasurementLabelCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("visual.measurementLabel"),
  sourceObservable: z.string().optional(),
  label: z.string().optional(),
  unit: z.string().optional()
});
export type VisualMeasurementLabelCapability = z.infer<typeof VisualMeasurementLabelCapabilitySchema>;

export const VisualDivergenceIndicatorCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("visual.divergenceIndicator"),
  sourceA: z.string().optional(),
  sourceB: z.string().optional(),
  color: z.string().optional()
});
export type VisualDivergenceIndicatorCapability = z.infer<typeof VisualDivergenceIndicatorCapabilitySchema>;

export const VisualReferenceLineCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("visual.referenceLine"),
  startPoint: Vector3Schema.optional(),
  endPoint: Vector3Schema.optional(),
  color: z.string().optional()
});
export type VisualReferenceLineCapability = z.infer<typeof VisualReferenceLineCapabilitySchema>;

/**
 * A deterministic, domain-neutral causal model. Gemini may choose and
 * parameterize one of these documented relationships, but runtime code owns
 * the numerical transition. Arbitrary model-authored JavaScript or equations
 * are deliberately not accepted here.
 */
export const CausalModelParameterSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  unit: z.string().min(1),
  value: z.number().finite(),
  minimum: z.number().finite(),
  maximum: z.number().finite(),
  step: z.number().positive()
}).refine(parameter => parameter.maximum > parameter.minimum, {
  message: 'Causal-model parameter maximum must exceed minimum'
}).refine(parameter => parameter.value >= parameter.minimum && parameter.value <= parameter.maximum, {
  message: 'Causal-model parameter value must be within its declared range'
});
export type CausalModelParameter = z.infer<typeof CausalModelParameterSchema>;

export const CausalModelStateSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  unit: z.string().min(1),
  initialValue: z.number().finite(),
  minimum: z.number().finite().optional(),
  maximum: z.number().finite().optional()
}).refine(state => state.minimum === undefined || state.maximum === undefined || state.maximum > state.minimum, {
  message: 'Causal-model state maximum must exceed minimum'
});
export type CausalModelState = z.infer<typeof CausalModelStateSchema>;

export const CausalRelationshipSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string().min(1),
    type: z.literal('linear'),
    inputId: z.string().min(1),
    outputStateId: z.string().min(1),
    gain: z.number().finite(),
    offset: z.number().finite()
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal('inverse-square'),
    inputId: z.string().min(1),
    outputStateId: z.string().min(1),
    coefficient: z.number().finite(),
    offset: z.number().finite(),
    epsilon: z.number().positive()
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal('first-order-response'),
    inputId: z.string().min(1),
    outputStateId: z.string().min(1),
    gain: z.number().finite(),
    baseline: z.number().finite(),
    timeConstantSeconds: z.number().positive()
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal('logistic-growth'),
    outputStateId: z.string().min(1),
    growthRatePerSecond: z.number().finite(),
    carryingCapacity: z.number().positive(),
    environmentInputId: z.string().min(1).optional(),
    environmentGain: z.number().finite().optional()
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal('selection'),
    outputStateId: z.string().min(1),
    environmentInputId: z.string().min(1),
    matchedFitness: z.number().positive(),
    mismatchedFitness: z.number().positive(),
    generationsPerSecond: z.number().positive()
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal('harmonic-sum'),
    outputStateId: z.string().min(1),
    frequencyInputId: z.string().min(1),
    harmonics: z.array(z.object({
      multiple: z.number().int().positive(),
      amplitude: z.number().finite(),
      phaseRadians: z.number().finite()
    })).min(1).max(32)
  })
]);
export type CausalRelationship = z.infer<typeof CausalRelationshipSchema>;

export const SimulationCausalModelCapabilitySchema = z.object({
  id: z.string().min(1),
  type: z.literal('simulation.causalModel'),
  title: z.string().min(1),
  integrationStepSeconds: z.number().positive().max(0.1),
  parameters: z.array(CausalModelParameterSchema),
  states: z.array(CausalModelStateSchema).min(1),
  relationships: z.array(CausalRelationshipSchema).min(1)
});
export type SimulationCausalModelCapability = z.infer<typeof SimulationCausalModelCapabilitySchema>;

export const VisualGraphCapabilitySchema = z.object({
  id: z.string().min(1),
  type: z.literal('visual.graph'),
  title: z.string().min(1),
  xAxisLabel: z.string().min(1),
  yAxisLabel: z.string().min(1),
  historySeconds: z.number().positive().max(120),
  series: z.array(z.object({
    stateId: z.string().min(1),
    label: z.string().min(1),
    color: z.string().min(1)
  })).min(1).max(8)
});
export type VisualGraphCapability = z.infer<typeof VisualGraphCapabilitySchema>;

export const AudioOscillatorBankCapabilitySchema = z.object({
  id: z.string().min(1),
  type: z.literal('audio.oscillatorBank'),
  label: z.string().min(1),
  frequencyParameterId: z.string().min(1),
  outputGain: z.number().min(0).max(0.25),
  harmonics: z.array(z.object({
    multiple: z.number().int().positive().max(64),
    amplitude: z.number().min(0).max(1)
  })).min(1).max(32)
});
export type AudioOscillatorBankCapability = z.infer<typeof AudioOscillatorBankCapabilitySchema>;

export const CapabilitySchema = z.discriminatedUnion("type", [
  VisualMeshCapabilitySchema,
  RigidBodyCapabilitySchema,
  ColliderCapabilitySchema,
  SurfaceMapCapabilitySchema,
  FlagCapabilitySchema,
  ThrusterCapabilitySchema,
  SpringCapabilitySchema,
  JointCapabilitySchema,
  ElectricChargeCapabilitySchema,
  MolecularBondCapabilitySchema,
  LennardJonesParticleCapabilitySchema,
  QuantumWavePacketCapabilitySchema,
  RelativisticFrameCapabilitySchema,
  LogicRulesCapabilitySchema,
  ForceFieldCapabilitySchema,
  VisualTrajectoryTrailCapabilitySchema,
  VisualMeasurementLabelCapabilitySchema,
  VisualDivergenceIndicatorCapabilitySchema,
  VisualReferenceLineCapabilitySchema,
  SimulationCausalModelCapabilitySchema,
  VisualGraphCapabilitySchema,
  AudioOscillatorBankCapabilitySchema
]);

export const PaintPropertyAffordanceSchema = z.object({
  id: z.string(),
  type: z.literal("paint-property"),
  targetEntityId: z.string()
});

export const RideAffordanceSchema = z.object({
  id: z.string(),
  type: z.literal("ride"),
  targetEntityId: z.string()
});

export const AdjustAngleAffordanceSchema = z.object({
  id: z.string(),
  type: z.literal("adjust-angle"),
  targetEntityId: z.string(),
  axis: z.enum(["x", "y", "z"]),
  minimumRadians: z.number(),
  maximumRadians: z.number(),
  radiansPerScreenPixel: z.number().positive(),
  observableId: z.string().min(1),
  feedback: z.object({
    label: z.string().min(1),
    instruction: z.string().min(1),
    color: z.string().min(1)
  })
}).refine(
  value => value.maximumRadians > value.minimumRadians,
  "maximumRadians must be greater than minimumRadians"
);

export const BasicAffordanceDefinitionSchema = z.discriminatedUnion("type", [
  PaintPropertyAffordanceSchema,
  AdjustAngleAffordanceSchema,
  RideAffordanceSchema
]);

export const ProjectionGestureShapeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("vector"),
    axis: z.enum(["free", "vertical"]),
    maxScreenDistancePixels: z.number().positive()
  }),
  z.object({
    kind: z.literal("path"),
    axis: z.literal("free"),
    maxScreenDistancePixels: z.number().positive(),
    minimumSampleDistancePixels: z.number().positive()
  })
]);

export const ProjectionGestureActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("set-linear-velocity"),
    response: z.enum(["opposes-drag", "follows-trace"]),
    maxSpeedMetersPerSecond: z.number().positive(),
    releaseSpring: z.boolean(),
    consumeAfterCommit: z.boolean()
  }),
  z.object({
    type: z.literal("set-friction-coefficient"),
    minimumCoefficient: z.number().min(0),
    maximumCoefficient: z.number().positive()
  }).refine(
    value => value.maximumCoefficient > value.minimumCoefficient,
    "maximumCoefficient must be greater than minimumCoefficient"
  )
]);

export const ProjectionGestureAffordanceSchema = z.object({
  id: z.string(),
  type: z.literal("projection-gesture"),
  targetEntityId: z.string(),
  anchorEntityId: z.string(),
  anchorSpace: z.enum(["entity-local", "world"]),
  anchorOffsetMeters: Vector3Schema,
  gesture: ProjectionGestureShapeSchema,
  action: ProjectionGestureActionSchema,
  feedback: z.object({
    label: z.string().min(1),
    instruction: z.string().min(1),
    color: z.string().min(1),
    valueUnit: z.string().min(1)
  })
});

export const AffordanceDefinitionSchema = z.discriminatedUnion("type", [
  PaintPropertyAffordanceSchema,
  AdjustAngleAffordanceSchema,
  RideAffordanceSchema,
  ProjectionGestureAffordanceSchema
]);

export const EntityDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  transform: TransformSchema.optional(),
  capabilities: z.array(CapabilitySchema),
  affordances: z.array(AffordanceDefinitionSchema).optional()
});

export const ArticulatedAssemblyMetadataSchema = z.object({
  id: z.string(),
  assemblyId: z.string(),
  variantId: z.string(),
  name: z.string(),
  color: z.string(),
  anchorEntityId: z.string(),
  endEntityId: z.string(),
  linkEntityIds: z.array(z.string()).min(1),
  nodeEntityIds: z.array(z.string()).min(1),
  linkLengthMeters: z.number().positive(),
  initialAnglesRad: z.array(z.number().finite()).min(1)
});
export type ArticulatedAssemblyMetadata = z.infer<typeof ArticulatedAssemblyMetadataSchema>;

export function readArticulatedAssemblyMetadata(value: unknown): ArticulatedAssemblyMetadata[] {
  const parsed = z.array(ArticulatedAssemblyMetadataSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

export const ModuleInstallationSchema = z.object({
  installationId: z.string(),
  moduleId: z.string(),
  moduleVersion: z.string(),
  bindings: z.record(z.string(), z.string()),
  configuration: z.record(z.string(), z.unknown()).optional(),
  installedAtRevision: z.number(),
  owns: z.object({
    observables: z.array(z.string()),
    presentations: z.array(z.string()),
    interactions: z.array(z.string()),
    challenges: z.array(z.string())
  })
});

export const ObservableDefinitionSchema = z.object({
  id: z.string(),
  valueType: z.enum(["scalar", "vector3", "boolean", "string"]),
  dimension: z.enum(["mass", "length", "time", "velocity", "acceleration", "energy", "angle", "friction", "none"]).optional(),
  unit: z.string().optional(),
  authority: z.string()
});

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

export const CanonicalWorldDocumentSchema = WorldDocumentAuthoringSchema;

// Inferred Types
export type Vector3 = z.infer<typeof Vector3Schema>;
export type Quaternion = z.infer<typeof QuaternionSchema>;
export type Transform = z.infer<typeof TransformSchema>;
export type Capability = z.infer<typeof CapabilitySchema>;
export type VisualMeshCapability = z.infer<typeof VisualMeshCapabilitySchema>;
export type RigidBodyCapability = z.infer<typeof RigidBodyCapabilitySchema>;
export type ColliderCapability = z.infer<typeof ColliderCapabilitySchema>;
export type AffordanceDefinition = z.infer<typeof AffordanceDefinitionSchema>;
export type ProjectionGestureAffordance = z.infer<typeof ProjectionGestureAffordanceSchema>;
export type AdjustAngleAffordance = z.infer<typeof AdjustAngleAffordanceSchema>;
export type ProjectionGestureAction = z.infer<typeof ProjectionGestureActionSchema>;

export interface ContributorIdentity {
  id?: string;
  name: string;
  avatarUrl?: string;
  role?: string;
}

export type EntityDefinition = z.infer<typeof EntityDefinitionSchema>;
export type ModuleInstallation = z.infer<typeof ModuleInstallationSchema>;
export type ObservableDefinition = z.infer<typeof ObservableDefinitionSchema>;
export type ValidatedWorldDocument = z.infer<typeof WorldDocumentAuthoringSchema>;
export type CanonicalWorldDocument = z.infer<typeof CanonicalWorldDocumentSchema>;
export type RawWorldDocument = unknown;
