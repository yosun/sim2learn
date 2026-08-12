import { z } from "zod";
import { EntityDefinitionSchema, ContributorIdentity, ModuleInstallationSchema } from "../document/schema";

export const BindingModeSchema = z.enum(["explicit", "suggest", "automatic"]);
export type BindingMode = z.infer<typeof BindingModeSchema>;

export const BindingResolutionSchema = z.object({
  mode: BindingModeSchema,
  confidence: z.number().optional(),
  candidateCount: z.number().optional()
});
export type BindingResolution = z.infer<typeof BindingResolutionSchema>;

export const EntityCreateCommandSchema = z.object({
  type: z.literal("entity.create"),
  entity: EntityDefinitionSchema
});

export const EntityUpdateCommandSchema = z.object({
  type: z.literal("entity.update"),
  entityId: z.string(),
  patch: z.record(z.string(), z.unknown())
});

export const ParameterSetCommandSchema = z.object({
  type: z.literal("parameter.set"),
  observableId: z.string(),
  value: z.unknown()
});

export const ModuleInstallCommandSchema = z.object({
  type: z.literal("module.install"),
  moduleId: z.string(),
  moduleVersion: z.string(),
  bindings: z.record(z.string(), z.string()),
  bindingMode: BindingModeSchema.optional(),
  bindingResolution: BindingResolutionSchema.optional(),
  configuration: z.record(z.string(), z.unknown()).optional(),
  contribution: z.object({
    author: z.string(),
    message: z.string()
  }).optional()
});

export const ModuleUninstallCommandSchema = z.object({
  type: z.literal("module.uninstall"),
  installationId: z.string()
});

// Internal, fully specified inverse for module.uninstall. Keeping the complete
// canonical installation makes uninstall -> undo lossless without placeholder
// commands or regenerated installation IDs.
export const ModuleRestoreCommandSchema = z.object({
  type: z.literal("module.restore"),
  installation: ModuleInstallationSchema
});

export const InteractionCommitCommandSchema = z.object({
  type: z.literal("interaction.commit"),
  interactionId: z.string(),
  targetEntityId: z.string(),
  reads: z.array(z.string()).optional(),
  writes: z.array(z.string()).optional(),
  result: z.object({
    property: z.string(),
    value: z.unknown(),
    previousValue: z.unknown().optional(),
    color: z.string().optional(),
    u: z.number().optional(),
    v: z.number().optional()
  })
});

export const WorldCommandSchema = z.discriminatedUnion("type", [
  EntityCreateCommandSchema,
  EntityUpdateCommandSchema,
  ParameterSetCommandSchema,
  ModuleInstallCommandSchema,
  ModuleUninstallCommandSchema,
  ModuleRestoreCommandSchema,
  InteractionCommitCommandSchema
]);

export type WorldCommand = z.infer<typeof WorldCommandSchema>;

export type WorldPatch = Record<string, unknown>;

export interface CommittedTransaction {
  id: string;
  command: WorldCommand;
  inverse: WorldCommand | WorldPatch; // Deterministic inverse for exact undo
  beforeRevision: number;
  afterRevision: number;
  author?: ContributorIdentity;
}

export interface CommandPreview {
  valid: boolean;
  installation?: {
    moduleId: string;
    bindings: Record<string, string>;
  };
  willAdd: {
    observables: string[];
    presentations: string[];
    uiPanels: string[];
  };
  conflicts: string[];
  warnings: string[];
}
