import { ModuleDefinition } from "../../core/modules/schema";

export const ChallengeLens: ModuleDefinition = {
  id: "lens.challenge",
  version: "1.0.0",
  moduleClass: "lens",
  requires: [], // Challenges are generic, they observe arbitrary things defined in configuration
  presentations: [
    {
      id: "challenge-status-ui",
      type: "ui-challenge-tracker"
    }
  ]
};
