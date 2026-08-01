import { EntityDefinition, ContributorIdentity } from "../document/schema";

export type BindingMode = "explicit" | "suggest" | "automatic";

export interface BindingResolution {
  mode: BindingMode;
  confidence?: number;
  candidateCount?: number;
}

export type WorldCommand =
  | { type: "entity.create"; entity: EntityDefinition }
  | { type: "entity.update"; entityId: string; patch: unknown }
  | { type: "parameter.set"; observableId: string; value: unknown }
  | {
      type: "module.install";
      moduleId: string;
      moduleVersion: string;
      bindings: Record<string, string>;
      bindingMode?: BindingMode;
      bindingResolution?: BindingResolution;
      configuration?: Record<string, unknown>;
      contribution?: {
        author: string;
        message: string;
      };
    }
  | { type: "module.uninstall"; installationId: string }
  | {
      type: "interaction.commit";
      interactionId: string;
      targetEntityId: string;
      reads?: string[];
      writes?: string[];
      result: {
        property: string;
        value: unknown;
        previousValue?: unknown;
        color?: string;
        u?: number;
        v?: number;
      };
    };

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
