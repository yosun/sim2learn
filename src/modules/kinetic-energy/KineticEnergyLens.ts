import { ModuleDefinition } from "../../core/modules/schema";

export const KineticEnergyLens: ModuleDefinition = {
  id: "physics.energy.kinetic",
  version: "1.0.0",
  moduleClass: "lens",
  requires: [
    { capability: "hasMass" },
    { capability: "hasVelocity" }
  ],
  derives: [
    {
      id: "{targetId}.kineticEnergy",
      valueType: "scalar",
      dimension: "energy",
      unit: "J",
      authority: "physics.energy.kinetic",
      dependencies: ["{targetId}.mass", "{targetId}.velocity"],
      derive: (context) => {
        const mass = context.get("{targetId}.mass") as number;
        const velocity = context.get("{targetId}.velocity") as number[];
        if (mass === undefined || !velocity) return 0;
        
        const speedSq = velocity[0]*velocity[0] + velocity[1]*velocity[1] + velocity[2]*velocity[2];
        return 0.5 * mass * speedSq;
      }
    }
  ],
  presentations: [
    {
      id: "kinetic-energy-bar",
      type: "ui-bar-chart",
      sourceObservable: "{targetId}.kineticEnergy"
    }
  ]
};
