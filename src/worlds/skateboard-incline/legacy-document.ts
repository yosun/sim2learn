import { RawWorldDocument } from "../../core/document/schema";

export const SkateboardWorldDocument: RawWorldDocument = {
  id: "world.skateboardIncline",
  name: "Skateboard on Inclined Plane",
  version: 1,
  metadata: {
    description: "Skateboard on an adjustable inclined plane teaching potential energy.",
    approximations: [
      "Simplified rigid body constrained to inclined plane instead of full wheel mechanics.",
      "Using effective rolling-resistance instead of explicit friction per wheel."
    ]
  },
  entities: [
    {
      id: "ramp-1",
      name: "Incline Ramp",
      capabilities: [
        { type: "hasSurface" },
        { 
          type: "rigidBody", 
          properties: { isStatic: true, shape: "box", size: [10, 0.5, 3], position: [0, -0.25, 0], rotation: [0, 0, 0.2] } 
        },
        {
          type: "visualMesh",
          properties: { shape: "box", size: [10, 0.5, 3], color: "#cccccc" }
        },
        {
          type: "surface.frictionMap",
          properties: { resolution: [64, 64], defaultFriction: 0.05 }
        }
      ],
      affordances: [
        {
          id: "ramp-1-paint",
          type: "paint-property",
          targetEntityId: "ramp-1"
        },
        {
          id: "ramp-1-adjust-angle",
          type: "adjust-angle",
          targetEntityId: "ramp-1",
          axis: "z",
          minimumRadians: 0,
          maximumRadians: Math.PI / 4,
          radiansPerScreenPixel: 0.006,
          observableId: "ramp-1.angle",
          feedback: {
            label: "Ramp angle",
            instruction: "Drag vertically to tilt the ramp",
            color: "#a78bfa"
          }
        }
      ]
    },
    {
      id: "skateboard-1",
      name: "Skateboard",
      capabilities: [
        { type: "hasMass" },
        { type: "hasVelocity" },
        { type: "hasPosition" },
        { type: "supportsCollision" },
        { type: "movable" },
        {
          type: "rigidBody",
          properties: { isStatic: false, shape: "box", size: [1, 0.2, 0.5], position: [4, 5, 0], mass: 2.5 }
        },
        {
          type: "visualMesh",
          properties: { shape: "box", size: [1, 0.2, 0.5], color: "#ff4444" }
        }
      ],
      affordances: [
        {
          id: "skateboard-1-ride",
          type: "ride",
          targetEntityId: "skateboard-1"
        }
      ]
    }
  ],
  observables: [
    {
      id: "ramp-1.angle",
      valueType: "scalar",
      dimension: "angle",
      unit: "degrees",
      authority: "user",
    },
    {
      id: "skateboard-1.mass",
      valueType: "scalar",
      dimension: "mass",
      unit: "kg",
      authority: "user",
    },
    {
      id: "skateboard-1.position",
      valueType: "vector3",
      dimension: "length",
      unit: "m",
      authority: "physics"
    },
    {
      id: "skateboard-1.velocity",
      valueType: "vector3",
      dimension: "velocity",
      unit: "m/s",
      authority: "physics"
    }
  ],
  interactions: [], // Loaded from modules or dynamically added
  installedModules: [
    {
      installationId: "inst-gravity",
      moduleId: "core.gravity",
      moduleVersion: "1.0.0",
      bindings: {},
      configuration: {},
      installedAtRevision: 0,
      owns: { observables: [], presentations: [], interactions: [], challenges: [] }
    },
    {
      installationId: "inst-inclined-plane",
      moduleId: "environment.inclinedPlane",
      moduleVersion: "1.0.0",
      bindings: { ramp: "ramp-1" },
      configuration: {},
      installedAtRevision: 0,
      owns: { observables: [], presentations: [], interactions: [], challenges: [] }
    },
    {
      installationId: "inst-potential-energy",
      moduleId: "physics.energy.potential",
      moduleVersion: "1.0.0",
      bindings: { entity: "skateboard-1" },
      configuration: {},
      installedAtRevision: 0,
      owns: { observables: ["skateboard-1.potentialEnergy"], presentations: [], interactions: [], challenges: [] }
    }
  ]
};
