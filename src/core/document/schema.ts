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
  color: z.string().optional()
});

export const RigidBodyCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.rigidBody"),
  localTransform: TransformSchema.optional(),
  isStatic: z.boolean(),
  massKg: z.number().optional()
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

export const CapabilitySchema = z.discriminatedUnion("type", [
  VisualMeshCapabilitySchema,
  RigidBodyCapabilitySchema,
  ColliderCapabilitySchema,
  SurfaceMapCapabilitySchema,
  FlagCapabilitySchema
]);

export const AffordanceDefinitionSchema = z.object({
  id: z.string(),
  type: z.string(),
  targetEntityId: z.string()
});

export const EntityDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  transform: TransformSchema.optional(),
  capabilities: z.array(CapabilitySchema),
  affordances: z.array(AffordanceDefinitionSchema).optional()
});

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

export interface ContributorIdentity {
  id?: string;
  name: string;
  avatarUrl?: string;
  role?: string;
}
export type ColliderCapability = z.infer<typeof ColliderCapabilitySchema>;
export type EntityDefinition = z.infer<typeof EntityDefinitionSchema>;
export type ModuleInstallation = z.infer<typeof ModuleInstallationSchema>;
export type ObservableDefinition = z.infer<typeof ObservableDefinitionSchema>;
export type ValidatedWorldDocument = z.infer<typeof WorldDocumentAuthoringSchema>;
export type CanonicalWorldDocument = z.infer<typeof CanonicalWorldDocumentSchema>;
export type RawWorldDocument = unknown;
