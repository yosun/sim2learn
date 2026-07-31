import { ModuleDefinition } from "../../core/modules/schema";

export const GravityModule: ModuleDefinition = {
  id: "core.gravity",
  version: "1.0.0",
  moduleClass: "core",
  requires: [], // Gravity is a world-level module, it doesn't require a specific entity capability to exist, it provides gravity to the world.
  derives: [
    {
      id: "world.gravity",
      valueType: "vector3",
      dimension: "acceleration",
      authority: "core.gravity",
      derive: () => [0, -9.81, 0] // Default Earth gravity
    }
  ]
};
