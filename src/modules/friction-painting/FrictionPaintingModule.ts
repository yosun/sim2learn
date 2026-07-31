import { ModuleDefinition } from "../../core/modules/schema";

export const FrictionPaintingModule: ModuleDefinition = {
  id: "interaction.frictionPainting",
  version: "1.0.0",
  moduleClass: "interaction",
  requires: [
    { affordance: "paint-property" }
  ],
  interactions: [
    {
      id: "friction-painter",
      type: "pointer-drag",
      targetAffordances: ["paint-property"],
      reads: [],
      writes: ["{targetId}.surface.frictionMap"]
    }
  ],
  presentations: [
    {
      id: "friction-paint-brush-ui",
      type: "ui-tool-selector"
    }
  ]
};
