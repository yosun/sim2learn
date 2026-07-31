import { ModuleDefinition } from "../../core/modules/schema";

export const InclinedPlaneModule: ModuleDefinition = {
  id: "environment.inclinedPlane",
  version: "1.0.0",
  moduleClass: "core",
  requires: [], 
  // Normally this would define capabilities for an inclined plane.
  // For the vertical slice, this simply represents the installed module that manages
  // the specific logic or observables related to the plane itself if needed.
  derives: [],
  interactions: [
    {
      id: "interaction.dragRampAngle",
      type: "dragAngle",
      targetCapabilities: ["adjustableAngle"],
      reads: [],
      writes: ["{entityId}.angle"]
    }
  ]
};
