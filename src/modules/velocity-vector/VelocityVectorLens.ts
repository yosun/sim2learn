import { ModuleDefinition } from "../../core/modules/schema";

export const VelocityVectorLens: ModuleDefinition = {
  id: "lens.velocityVector",
  version: "1.0.0",
  moduleClass: "lens",
  requires: [
    { capability: "hasPosition" },
    { capability: "hasVelocity" }
  ],
  presentations: [
    {
      id: "velocity-arrow-3d",
      type: "3d-vector-arrow",
      sourceObservable: "{targetId}.velocity"
    }
  ]
};
