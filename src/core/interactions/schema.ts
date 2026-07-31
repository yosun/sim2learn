export interface ObservableReference {
  entityId: string;
  path: string; // e.g., "velocity", "position", "mass"
}

export interface PropertyReference {
  entityId: string;
  path: string; // e.g., "surface.frictionMap"
}

export interface AffordanceConstraint {
  type: string; // e.g., "requiresTool", "maxValue"
  value: unknown;
}

export interface AffordanceDefinition {
  id: string;
  type: string; // e.g., "paint-property", "adjust-angle", "ride"
  targetEntityId: string;
  parameters?: Record<string, unknown>;
  reads?: ObservableReference[];
  writes?: PropertyReference[];
  constraints?: AffordanceConstraint[];
}

export interface InteractionDefinition {
  id: string;
  type: string;
  targetCapabilities?: string[];
  targetAffordances?: string[]; // semantic affordance types
  reads: string[]; 
  writes: string[];
  parameters?: Record<string, unknown>;
}
