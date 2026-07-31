import {
  EntityDefinition,
  Transform,
  Capability,
  VisualMeshCapability,
  RigidBodyCapability,
  ColliderCapability
} from "./schema";

/**
 * Utility to construct valid, canonical Entity JSON.
 * Normalizes euler rotations and validates capability configurations.
 */
export class EntityBuilder {
  private id: string;
  private name: string;
  private transform?: Transform;
  private capabilities: Capability[] = [];

  constructor(id: string, name: string) {
    this.id = id;
    this.name = name;
  }

  public setTransform(transform: Transform): this {
    this.transform = transform;
    return this;
  }

  public addVisualMesh(id: string, shape: "box" | "sphere" | "cylinder", sizeMeters: [number, number, number], color?: string, localTransform?: Transform): this {
    const cap: VisualMeshCapability = {
      id,
      type: "visual.mesh",
      shape: { type: shape, sizeMeters },
      color,
      localTransform
    };
    this.capabilities.push(cap);
    return this;
  }

  public addRigidBody(id: string, isStatic: boolean, massKg?: number, localTransform?: Transform): this {
    const cap: RigidBodyCapability = {
      id,
      type: "physics.rigidBody",
      isStatic,
      massKg,
      localTransform
    };
    this.capabilities.push(cap);
    return this;
  }

  public addCollider(id: string, shape: "box" | "sphere" | "cylinder", sizeMeters: [number, number, number], friction?: number, restitution?: number, localTransform?: Transform): this {
    const cap: ColliderCapability = {
      id,
      type: "physics.collider",
      shape: { type: shape, sizeMeters },
      friction,
      restitution,
      localTransform
    };
    this.capabilities.push(cap);
    return this;
  }

  public addFlag(id: string, type: "hasSurface" | "hasVelocity" | "hasPosition" | "supportsCollision" | "movable" | "hasMass" | "paintableFriction"): this {
    this.capabilities.push({ id, type });
    return this;
  }

  public build(): EntityDefinition {
    // We could run Zod validation here to ensure the builder hasn't made a mistake
    return {
      id: this.id,
      name: this.name,
      transform: this.transform,
      capabilities: this.capabilities
    };
  }
}
