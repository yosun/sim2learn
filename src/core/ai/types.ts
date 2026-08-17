import { CanonicalWorldDocument, Capability } from '../document/schema';
import { WorldCommand } from '../commands/schema';
import type {
  ExperimentClosure,
  LearningWorldIntent,
  UnsupportedCapability,
  WorldIntelligenceTrace
} from './intelligenceSchemas';

/**
 * Provenance trace links generated runtime constructs back to conceptual intent.
 */
export interface ProvenanceTrace {
  learningGoal?: string;
  phenomenon?: string;
  conceptualEntityId?: string;
  conceptualRelationshipId?: string;
  resolvedPrimitiveId?: string;
  commandId?: string;
  runtimeEntityId?: string;
  observableId?: string;
  expectationId?: string;
}

export type ArticulatedConnectionSpec =
  | {
      type: 'joint';
      jointType: 'revolute' | 'spherical' | 'prismatic';
      axis: [number, number, number];
    }
  | {
      type: 'spring';
      stiffness: number;
      damping: number;
      restLengthMeters: number;
    };

/**
 * Concept-neutral description of a serial articulated assembly. Pendulums,
 * robot arms, hanging chains, and spring-linked bodies all compile through
 * this same specification.
 */
export interface ArticulatedAssemblySpec {
  id: string;
  name: string;
  segmentCount: number;
  anchorPosition: [number, number, number];
  linkLengthMeters: number;
  initialAnglesRad: number[];
  connection: ArticulatedConnectionSpec;
  linkRadiusMeters: number;
  nodeRadiusMeters: number;
  linkMassKg: number;
  nodeMassKg: number;
  sensitivityComparison: boolean;
}

export interface ArticulationMembership {
  assemblyId: string;
  part: 'anchor' | 'link' | 'node';
  index: number;
}

export interface PlanEntitySpec {
  id: string;
  name: string;
  role: string;
  description: string;
  shape?: 'box' | 'sphere' | 'cylinder';
  sizeMeters?: [number, number, number];
  isStatic?: boolean;
  initialPosition?: [number, number, number];
  initialVelocity?: [number, number, number];
  massKg?: number;
  color?: string;
  opacity?: number;
  capabilities?: string[];
  articulation?: ArticulationMembership;
  provenance?: ProvenanceTrace;
}

export interface PlanRelationshipSpec {
  sourceEntityId: string;
  targetEntityId: string;
  type: 'spring' | 'joint' | 'orbital_gravity' | 'force_field' | 'collision' | 'tether';
  parameters?: Record<string, unknown>;
  provenance?: ProvenanceTrace;
}

export interface ManipulableVariableSpec {
  id: string;
  name: string;
  targetEntityId?: string;
  property: string;
  min?: number;
  max?: number;
  step?: number;
  initialValue: unknown;
  unit?: string;
  description?: string;
  provenance?: ProvenanceTrace;
}

export interface MeasurableObservableSpec {
  id: string;
  name?: string;
  valueType: 'scalar' | 'vector3' | 'boolean' | 'string';
  dimension?: 'mass' | 'length' | 'time' | 'velocity' | 'acceleration' | 'energy' | 'angle' | 'friction' | 'none';
  unit?: string;
  targetEntityId?: string;
  property?: string;
  provenance?: ProvenanceTrace;
}

export interface BehaviorExpectationSpec {
  id: string;
  description: string;
  targetEntityId: string;
  property: 'position' | 'velocity' | 'speed' | 'acceleration' | 'distance' | 'observable' | 'force' | 'energy';
  condition: 'sustained_motion' | 'bounded_range' | 'directional_force' | 'non_zero' | 'increasing' | 'decreasing' | 'orbit_sustained' | 'constant';
  referenceEntityId?: string;
  observableId?: string;
  expectedValue?: unknown;
  tolerance?: number;
  provenance?: ProvenanceTrace;
}

export interface WorldPlan {
  prompt: string;
  learningGoal: string;
  phenomena: string[];
  entities: PlanEntitySpec[];
  relationships: PlanRelationshipSpec[];
  constraints: string[];
  initialConditions: Record<string, unknown>;
  manipulableVariables: ManipulableVariableSpec[];
  expectedBehaviors: BehaviorExpectationSpec[];
  measurableObservables: MeasurableObservableSpec[];
  requiredCapabilities: string[];
  regime?: 'macroscopic.mechanics' | 'electromagnetism' | 'chemistry.molecular_dynamics' | 'quantum.mechanics' | 'relativity';
  gravityVector?: [number, number, number];
  semanticDecomposition?: SemanticDecomposition;
  explanatoryNeed?: ExplanatoryNeed;
  experimentDesign?: ExperimentDesign;
  articulatedAssemblies?: ArticulatedAssemblySpec[];
}

/**
 * Resolved Construction Plan (Refinement 8)
 * Executable construction specification using strictly supported Worldmatica runtime primitives.
 */
export interface ResolvedCapability {
  capability: Capability;
  provenance: ProvenanceTrace;
}

export interface ResolvedEntity {
  conceptualId: string;
  runtimeId: string;
  name: string;
  primitive: 'box' | 'sphere' | 'cylinder';
  semanticRole?: string;
  sizeMeters: [number, number, number];
  isStatic: boolean;
  position: [number, number, number];
  rotationQuat: [number, number, number, number];
  initialVelocity?: [number, number, number];
  massKg?: number;
  color: string;
  opacity?: number;
  articulation?: ArticulationMembership;
  variantId?: string;
  resolvedCapabilities: ResolvedCapability[];
  provenance: ProvenanceTrace;
}

export interface ResolvedWorldPlan {
  worldId: string;
  conceptualPlan: WorldPlan;
  resolvedEntities: ResolvedEntity[];
  regime: 'macroscopic.mechanics' | 'electromagnetism' | 'chemistry.molecular_dynamics' | 'quantum.mechanics' | 'relativity';
  gravityVector: [number, number, number];
  installedModuleIds: string[];
  provenance: ProvenanceTrace;
}

export interface BehaviorExpectationResult {
  id: string;
  description: string;
  targetEntityId?: string;
  expected: string;
  observed: string;
  passed: boolean;
  details?: string;
  provenance?: ProvenanceTrace;
}

/**
 * Evidence for causal perturbation testing (Refinement 9)
 */
export interface CausalProbeEvidence {
  variableId: string;
  variableName: string;
  targetEntityId?: string;
  property: string;
  probes: Array<{
    probeFactor: number;
    value: unknown;
    outcomeDescription: string;
    finalSpeed?: number;
    finalDisplacement?: number;
  }>;
  effectDetected: boolean;
}

export interface InspectionEvidence {
  schemaValid: boolean;
  runtimeValid: boolean;
  behaviorValid: boolean;
  expectations: BehaviorExpectationResult[];
  causalProbes?: CausalProbeEvidence[];
  observables: Record<string, unknown>;
  warnings: string[];
  physicsStats?: {
    maxSpeed: number;
    minDistance?: number;
    maxDistance?: number;
    isStable: boolean;
  };
}

export interface PlanValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  resolvedCapabilities: string[];
}

export interface GenerativeWorldResult {
  success: boolean;
  document?: CanonicalWorldDocument;
  plan?: WorldPlan;
  resolvedPlan?: ResolvedWorldPlan;
  commands?: WorldCommand[];
  evidence?: InspectionEvidence;
  structuralRepairAttempts: number;
  behavioralRepairAttempts: number;
  errors?: string[];
  userFacingSummary?: string;
  semanticDecomposition?: SemanticDecomposition;
  explanatoryNeed?: ExplanatoryNeed;
  experimentDesign?: ExperimentDesign;
  worldIntent?: LearningWorldIntent;
  experimentClosure?: ExperimentClosure;
  intelligenceTrace?: WorldIntelligenceTrace;
  unsupportedCapabilities?: UnsupportedCapability[];
}

// ─── Semantic Decomposition Types ────────────────────────────────

export type ValueProvenance = 'user-specified' | 'model-inferred' | 'real-world-reference' | 'platform-default';

export interface SemanticActorSpec {
  id: string;
  kind: string;           // e.g. 'person', 'block', 'sphere', 'handle'
  description?: string;
  dynamic: boolean;
  massKg?: number;        // undefined until resolution if not user-specified
  volumeM3?: number;      // undefined until resolution if not user-specified
  articulatedAssembly?: ArticulatedAssemblySpec;
  provenance?: ValueProvenance;
}

export interface SemanticEnvironmentSpec {
  kind: 'fluid' | 'solid_surface' | 'vacuum';
  surrounds?: string[];   // actor ids surrounded by this environment
  densityKgM3?: number;   // undefined until resolution unless user-specified
  dragCoefficient?: number;
  provenance?: ValueProvenance;
}

export interface SemanticFieldSpec {
  kind: 'gravity' | 'buoyancy' | 'orbital' | 'electromagnetic';
  regime?: 'zero' | 'low' | 'earth' | 'high';
  explicitValue?: number;             // only if user specified a number
  namedBody?: string;                 // 'jupiter', 'moon', 'mars', etc.
  appliesTo?: string[];               // actor ids
  provenance?: ValueProvenance;
}

export interface SemanticConstraintSpec {
  kind: 'spring' | 'tether' | 'flexible_connector' | 'joint' | 'contact';
  connects: string[];                 // [endpointA_id, endpointB_id]
  stiffness?: number;                 // undefined until resolution unless user-specified
  damping?: number;
  restLength?: number;
  resolution?: number;                // for flexible_connector: node count
  endpoints?: { driven?: boolean; anchored?: boolean }[];
  provenance?: ValueProvenance;
}

export interface SemanticComparisonSpec {
  variable: string;                   // e.g. 'tension', 'gravity', 'mass', 'density'
  variants: number;                   // e.g. 2
  controlledVariables?: string[];     // variables held constant
  provenance?: ValueProvenance;
}

export interface SemanticDriverSpec {
  kind: 'oscillatory' | 'constant_force' | 'impulse';
  appliesTo: string;
  frequency?: number;
  amplitude?: number;
  provenance?: ValueProvenance;
}

export interface SemanticBoundarySpec {
  kind: 'ground' | 'ceiling' | 'wall' | 'floor' | 'seabed';
  description?: string;
  provenance?: ValueProvenance;
}

export interface SemanticObservableRequest {
  quantity: string;       // e.g. 'position', 'velocity', 'buoyant_force', 'apparent_weight'
  ofActor?: string;
  provenance?: ValueProvenance;
}

export interface SemanticDecomposition {
  prompt: string;
  qualitativeGoals: string[];
  actors: SemanticActorSpec[];
  environments: SemanticEnvironmentSpec[];
  fields: SemanticFieldSpec[];
  constraints: SemanticConstraintSpec[];
  boundaries: SemanticBoundarySpec[];
  drivers: SemanticDriverSpec[];
  requestedComparisons: SemanticComparisonSpec[];
  observables: SemanticObservableRequest[];
  interventions: string[];        // e.g. ['change fluid density', 'adjust gravity']
}

// ─── ExplanatoryNeed & Experiment Design Types ───────────────────────

export type EvidenceType =
  | 'sensitivity_to_initial_conditions'
  | 'causal_parameter_effect'
  | 'threshold_transition'
  | 'conservation'
  | 'equilibrium'
  | 'frequency_response'
  | 'comparative_difference'
  | 'trajectory_behavior'
  | 'force_balance'
  | 'temporal_evolution';

export interface ExplanatoryNeed {
  claimOrQuestion: string;
  evidenceType: EvidenceType;
  targetQuantities: string[];
  interventionCandidates: string[];
  comparisonCandidates: string[];
  expectedQualitativeRelationship?: string;
}

export type ExplanatoryStrategy =
  | 'direct_observation'
  | 'controlled_comparison'
  | 'perturbation_comparison'
  | 'parameter_sweep'
  | 'threshold_comparison'
  | 'conservation_tracking'
  | 'trajectory_comparison';

export type SemanticPerturbationMagnitude = 'small_relative' | 'medium_relative' | 'large_relative';

export interface ExperimentVariantSpec {
  id: string;
  name: string;
  color?: string;
  perturbationMagnitude?: SemanticPerturbationMagnitude;
  perturbedParameter?: string;
  initialConditionOverrides?: Record<string, unknown>;
  parameterOverrides?: Record<string, unknown>;
}

export interface MeasurementSpec {
  id: string;
  name: string;
  quantity: string;
  unit?: string;
  targetEntities?: string[];
  expression?: string;
}

export interface VisualizationSpec {
  type: 'visual.trajectoryTrail' | 'visual.measurementLabel' | 'visual.referenceLine' | 'visual.divergenceIndicator' | 'graph' | 'visual.equilibrium_marker';
  sourceObservable?: string;
  sourceA?: string;
  sourceB?: string;
  targetEntityId?: string;
  secondaryTargetEntityId?: string;
  historySeconds?: number;
  label?: string;
  color?: string;
  unit?: string;
  startPoint?: [number, number, number];
  endPoint?: [number, number, number];
  parameters?: Record<string, unknown>;
}

export interface ExperimentSuccessCriterion {
  id: string;
  phase: 'initial' | 'subsequent' | 'final';
  observableId: string;
  condition: 'less_than' | 'greater_than' | 'diverges_substantially' | 'conserved' | 'peak_amplitude';
  normalizedThreshold?: number;
  description: string;
}

export interface ExperimentDesign {
  explanatoryGoal: string;
  strategy: ExplanatoryStrategy;
  variants: ExperimentVariantSpec[];
  controlledVariables: string[];
  independentVariables: string[];
  dependentVariables: string[];
  measurements: MeasurementSpec[];
  visualizations: VisualizationSpec[];
  successCriteria: ExperimentSuccessCriterion[];
}
