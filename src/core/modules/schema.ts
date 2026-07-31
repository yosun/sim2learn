import { ObservableDefinition } from "../observables/schema";
import { InteractionDefinition } from "../interactions/schema";

export interface CapabilityRequirement {
  capability?: string;
  affordance?: string;
}

export interface PresentationDefinition {
  id: string;
  type: string;
  target?: string;
  sourceObservable?: string;
}

export interface ModuleValidationDefinition {
  id: string;
  description: string;
}

export interface ModuleDefinition {
  id: string;
  version: string;
  moduleClass: "lens" | "interaction" | "core";
  requires: CapabilityRequirement[];
  derives?: ObservableDefinition[];
  interactions?: InteractionDefinition[];
  presentations?: PresentationDefinition[];
  tests?: ModuleValidationDefinition[];
}
