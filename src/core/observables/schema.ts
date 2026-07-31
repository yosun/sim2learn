export interface ObservableContext {
  get(id: string): unknown;
}

export interface ObservableDefinition<T = unknown> {
  id: string;
  valueType: "scalar" | "vector3" | "boolean" | "string";
  dimension?: "mass" | "length" | "time" | "velocity" | "acceleration" | "energy" | "angle" | "friction" | "none";
  unit?: string;
  frame?: "world" | "local" | string;
  authority: string; // the moduleId or "user" that has authority over this
  dependencies?: string[];
  derive?: (context: ObservableContext) => T;
}

export interface ObservableState<T = unknown> {
  id: string;
  value: T;
  version: number;
  lastUpdatedBy: string;
  timestamp: number;
}
