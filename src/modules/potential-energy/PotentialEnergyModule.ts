import { ModuleDefinition } from "../../core/modules/schema";
import { ObservableContext } from "../../core/observables/schema";

// This module provides the logic to calculate potential energy of an entity
// PE = m * g * h
// It requires an entity to have mass and height (position.y).

export const PotentialEnergyModule: ModuleDefinition = {
  id: "physics.energy.potential",
  version: "1.0.0",
  moduleClass: "core",
  requires: [
    { capability: "hasMass" },
    { capability: "hasPosition" }
  ],
  derives: [
    {
      id: "{entityId}.potentialEnergy", // Template ID, resolved upon installation binding
      valueType: "scalar",
      dimension: "energy",
      unit: "Joule",
      authority: "physics.energy.potential",
      dependencies: ["{entityId}.mass", "{entityId}.position", "world.gravity"],
      derive: (context: ObservableContext) => {
        // Here we'd map the actual resolved IDs, for example:
        // context.get("skateboard-1.mass")
        // But for the definition, we'll assume a wrapper passes the resolved context, 
        // or we handle this at the runtime binding layer.
        
        // This is pseudo-implementation for the schema definition
        const mass = context.get("mass") as number;
        const position = context.get("position") as [number, number, number];
        const gravity = context.get("world.gravity") as [number, number, number];
        
        if (mass === undefined || position === undefined || gravity === undefined) return 0;
        
        const h = position[1]; // y is up
        const g = Math.abs(gravity[1]); // magnitude of gravity
        
        return mass * g * h;
      }
    }
  ],
  presentations: [
    {
      id: "potential-energy-bar",
      type: "ui-bar-chart",
      sourceObservable: "{entityId}.potentialEnergy"
    }
  ]
};
