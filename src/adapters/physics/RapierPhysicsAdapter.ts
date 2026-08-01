import { PhysicsAdapter, RuntimeTransform } from "./PhysicsAdapter";
import { CanonicalWorldDocument, RigidBodyCapability, ColliderCapability } from "../../core/document/schema";
import { WorldCommand } from "../../core/commands/schema";

// @ts-ignore - we import dynamic to ensure it runs in browser or init phase
import type RAPIER from "@dimforge/rapier3d";

function assertNever(value: never): never {
  throw new Error(`Unhandled capability type: ${JSON.stringify(value)}`);
}

export class RapierPhysicsAdapter implements PhysicsAdapter {
  private world!: RAPIER.World;
  private RAPIER!: typeof import("@dimforge/rapier3d");
  private bodies = new Map<string, RAPIER.RigidBody>();
  private colliders = new Map<string, RAPIER.Collider>();

  public async initialize(): Promise<void> {
    this.RAPIER = await import("@dimforge/rapier3d");
    this.world = new this.RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
  }

  public reconcile(document: CanonicalWorldDocument): void {
    // Synchronize gravity with document installedModules
    const gravityModule = (document.installedModules || []).find(
      m => m.moduleId === "core.gravity"
    );

    if (gravityModule) {
      const gVal = (gravityModule.configuration?.gravity as [number, number, number]) || [0, -9.81, 0];
      this.world.gravity = { x: gVal[0], y: gVal[1], z: gVal[2] };
    } else {
      // If core.gravity module is uninstalled / turned off, set zero gravity
      this.world.gravity = { x: 0.0, y: 0.0, z: 0.0 };
    }

    for (const [entityId, entity] of Object.entries(document.entities)) {
      
      let rbCap: RigidBodyCapability | undefined;
      let collCap: ColliderCapability | undefined;

      for (const cap of entity.capabilities) {
        if (cap.type === "physics.rigidBody") {
          rbCap = cap;
        } else if (cap.type === "physics.collider") {
          collCap = cap;
        } else {
          // Exhaustiveness check for all other capabilities.
          // Note: we don't throw for visual or flag capabilities here, because Rapier doesn't handle them.
          // But if we wanted strict exhaustiveness across all adapters, we would switch on type and do nothing for non-physics.
          switch (cap.type) {
            case "visual.mesh":
            case "hasSurface":
            case "hasVelocity":
            case "hasPosition":
            case "supportsCollision":
            case "movable":
            case "hasMass":
            case "paintableFriction":
            case "surface.frictionMap":
              break;
            default:
              assertNever(cap);
          }
        }
      }
      
      if (rbCap) {
        if (!this.bodies.has(entityId)) {
          this.createBody(entityId, entity.transform, rbCap, collCap);
        } else {
          // Update body logic here if needed
        }
      } else if (collCap) {
        // According to our semantic rules, a collider without a rigid body is invalid in our world
        throw new Error(`Entity ${entityId} has a collider but no rigid body.`);
      }
    }
  }

  private createBody(entityId: string, rootTransform: any, rbCap: RigidBodyCapability, collCap?: ColliderCapability) {
    const bodyDesc = rbCap.isStatic 
      ? this.RAPIER.RigidBodyDesc.fixed() 
      : this.RAPIER.RigidBodyDesc.dynamic();
      
    // Apply entity root transform
    if (rootTransform?.position) {
      bodyDesc.setTranslation(rootTransform.position[0], rootTransform.position[1], rootTransform.position[2]);
    }

    if (rootTransform?.rotation) {
      // Must be a quaternion in canonical document
      if (rootTransform.rotation.type === "quaternion") {
        const q = rootTransform.rotation.value;
        bodyDesc.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
      } else {
        throw new Error(`Invalid canonical document: rotation is not a quaternion on entity ${entityId}`);
      }
    }

    const body = this.world.createRigidBody(bodyDesc);
    this.bodies.set(entityId, body);

    // Create collider if present
    if (collCap) {
      let colliderDesc: RAPIER.ColliderDesc | null = null;
      const shape = collCap.shape;

      if (shape.type === "box" && shape.sizeMeters) {
        colliderDesc = this.RAPIER.ColliderDesc.cuboid(shape.sizeMeters[0]/2, shape.sizeMeters[1]/2, shape.sizeMeters[2]/2);
      } else if (shape.type === "sphere" && shape.radiusMeters) {
        colliderDesc = this.RAPIER.ColliderDesc.ball(shape.radiusMeters);
      } else {
        throw new Error(`Missing dimensions for collider on entity ${entityId}`);
      }

      if (colliderDesc) {
        if (collCap.restitution !== undefined) {
          colliderDesc.setRestitution(collCap.restitution);
        }
        if (collCap.friction !== undefined) {
          colliderDesc.setFriction(collCap.friction);
        }

        // Apply local offset if any
        if (collCap.localTransform?.position) {
          colliderDesc.setTranslation(collCap.localTransform.position[0], collCap.localTransform.position[1], collCap.localTransform.position[2]);
        }
        if (collCap.localTransform?.rotation && collCap.localTransform.rotation.type === "quaternion") {
          const q = collCap.localTransform.rotation.value;
          colliderDesc.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
        }

        const collider = this.world.createCollider(colliderDesc, body);
        this.colliders.set(entityId, collider);
      }
    }
  }

  public step(_deltaSeconds: number): void {
    if (!this.world) return;
    this.world.step();
  }

  public getTransform(entityId: string): RuntimeTransform | undefined {
    const body = this.bodies.get(entityId);
    if (!body) return undefined;
    
    const pos = body.translation();
    const rot = body.rotation();

    return {
      position: [pos.x, pos.y, pos.z],
      rotation: [rot.x, rot.y, rot.z, rot.w]
    };
  }
  
  public getVelocity(entityId: string): [number, number, number] | undefined {
    const body = this.bodies.get(entityId);
    if (!body) return undefined;
    
    const vel = body.linvel();
    return [vel.x, vel.y, vel.z];
  }

  public applyCommand(command: WorldCommand): void {
    if (command.type === "interaction.commit") {
      if (command.result.property === "friction" && typeof command.result.value === "number") {
        this.setFriction(command.targetEntityId, command.result.value);
      }
    }
  }

  public setFriction(entityId: string, friction: number): void {
    const collider = this.colliders.get(entityId);
    if (collider) {
      collider.setFriction(friction);
    }
  }

  public reset(): void {
    this.bodies.clear();
    this.colliders.clear();
    if (this.world) {
        this.world.free();
    }
    this.world = new this.RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
  }

  public dispose(): void {
    this.bodies.clear();
    this.colliders.clear();
    if (this.world) {
      this.world.free();
    }
  }
}
