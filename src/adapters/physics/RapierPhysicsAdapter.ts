import { PhysicsAdapter, RuntimeTransform, EntityPhysicsState } from "./PhysicsAdapter";
import { CanonicalWorldDocument, RigidBodyCapability, ColliderCapability, ThrusterCapability, SpringCapability } from "../../core/document/schema";
import { WorldCommand } from "../../core/commands/schema";
import { logger } from '../../core/logging/Logger';

// @ts-ignore - we import dynamic to ensure it runs in browser or init phase
import type RAPIER from "@dimforge/rapier3d";

import { evaluatePhysicsExpression } from '../../core/physics/expressionEvaluator';

function assertNever(value: never): never {
  throw new Error(`Unhandled capability type: ${JSON.stringify(value)}`);
}

function rotateVectorByQuaternion(
  v: [number, number, number],
  q: [number, number, number, number] | { x: number; y: number; z: number; w: number }
): [number, number, number] {
  const [vx, vy, vz] = v;
  const qx = Array.isArray(q) ? q[0] : q.x;
  const qy = Array.isArray(q) ? q[1] : q.y;
  const qz = Array.isArray(q) ? q[2] : q.z;
  const qw = Array.isArray(q) ? q[3] : q.w;

  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);

  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx)
  ];
}

function getQuaternionFromRotation(rot: any): [number, number, number, number] {
  if (!rot) return [0, 0, 0, 1];
  if (rot.type === "quaternion" && Array.isArray(rot.value) && rot.value.length === 4) {
    return rot.value as [number, number, number, number];
  }
  if (rot.type === "euler" && rot.value) {
    const [x, y, z] = rot.value;
    const c1 = Math.cos(x / 2), s1 = Math.sin(x / 2);
    const c2 = Math.cos(y / 2), s2 = Math.sin(y / 2);
    const c3 = Math.cos(z / 2), s3 = Math.sin(z / 2);
    return [
      s1 * c2 * c3 + c1 * s2 * s3,
      c1 * s2 * c3 - s1 * c2 * s3,
      c1 * c2 * s3 + s1 * s2 * c3,
      c1 * c2 * c3 - s1 * s2 * s3
    ];
  }
  return [0, 0, 0, 1];
}

export class RapierPhysicsAdapter implements PhysicsAdapter {
  private world!: RAPIER.World;
  private RAPIER!: typeof import("@dimforge/rapier3d");
  private bodies = new Map<string, RAPIER.RigidBody>();
  private colliders = new Map<string, RAPIER.Collider>();
  private joints = new Map<string, RAPIER.ImpulseJoint>();
  private mouseDragTargets = new Map<string, { targetPoint: [number, number, number]; stiffness: number }>();
  private directManipulations = new Map<string, {
    originalBodyType: RAPIER.RigidBodyType;
    targetPoint: [number, number, number];
  }>();
  private entityCustomParams = new Map<string, Record<string, number>>();
  private document?: CanonicalWorldDocument;

  private runtime?: any;
  private totalTimeSeconds = 0;

  public setRuntime(runtime: any) {
    this.runtime = runtime;
  }

  /**
   * Set a custom parameter on an entity for use in force field expressions.
   * Enables live formula evaluation where slider changes propagate to physics.
   */
  public setEntityCustomParam(entityId: string, key: string, value: number): void {
    if (!this.entityCustomParams.has(entityId)) {
      this.entityCustomParams.set(entityId, {});
    }
    this.entityCustomParams.get(entityId)![key] = value;
  }

  public getEntityCustomParam(entityId: string, key: string): number | undefined {
    return this.entityCustomParams.get(entityId)?.[key];
  }

  public getEntityCustomParams(entityId: string): Record<string, number> {
    return this.entityCustomParams.get(entityId) || {};
  }

  public async initialize(): Promise<void> {
    this.RAPIER = await import("@dimforge/rapier3d");
    if (typeof (this.RAPIER as any).init === 'function') {
      await (this.RAPIER as any).init();
    }
    this.world = new this.RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
  }

  public reconcile(document: CanonicalWorldDocument): void {
    this.document = document;
    // Synchronize gravity with document regimeConfig or installedModules
    const gravityModule = (document.installedModules || []).find(
      m => m.moduleId === "core.gravity"
    );

    if (gravityModule) {
      const gVal = (gravityModule.configuration?.gravity as [number, number, number]) || [0, -9.81, 0];
      this.world.gravity = { x: gVal[0], y: gVal[1], z: gVal[2] };
    } else if (document.regimeConfig && (document.regimeConfig as any).gravity) {
      const gVal = (document.regimeConfig as any).gravity;
      this.world.gravity = { x: gVal[0], y: gVal[1], z: gVal[2] };
    } else {
      // Default to zero gravity if neither core.gravity module nor regimeConfig gravity is specified
      this.world.gravity = { x: 0.0, y: 0.0, z: 0.0 };
    }

    logger.debug('world', 'physics.reconcile', {
      entityIds: Object.keys(document.entities || {}),
    });

    const entityExists = (id: string) => {
      if (!document.entities) return false;
      if (Array.isArray(document.entities)) {
        return (document.entities as any[]).some((e: any) => e?.id === id);
      }
      return Boolean(document.entities[id]);
    };

    // Remove rigid bodies for entities that no longer exist in document.entities
    for (const [existingId, body] of Array.from(this.bodies.entries())) {
      if (!entityExists(existingId)) {
        logger.debug('world', 'physics.removeBody', { entityId: existingId });
        if (this.world) {
          this.world.removeRigidBody(body);
        }
        this.bodies.delete(existingId);
        this.colliders.delete(existingId);
      }
    }

    const entitiesMap = Array.isArray(document.entities)
      ? Object.fromEntries((document.entities as any[]).map(e => [e.id, e]))
      : document.entities;

    // Remove joints for capabilities that no longer exist
    for (const [existingJointId, joint] of Array.from(this.joints.entries())) {
      // Joint IDs are tracked as `${entityId}:${capabilityId}`
      const [entId, capId] = existingJointId.split(':');
      const ent = entitiesMap[entId];
      const capExists = ent && Array.isArray((ent as any).capabilities) && 
        (ent as any).capabilities.some((c: any) => c.id === capId && c.type === "physics.joint");
      
      if (!capExists) {
        if (this.world) {
          this.world.removeImpulseJoint(joint, true);
        }
        this.joints.delete(existingJointId);
      }
    }

    for (const [entityId, entity] of Object.entries(entitiesMap || {})) {
      
      let rbCap: RigidBodyCapability | undefined;
      let collCap: ColliderCapability | undefined;

      for (const cap of (entity as any).capabilities || []) {
        if (cap.type === "physics.rigidBody") {
          rbCap = cap;
        } else if (cap.type === "physics.collider") {
          collCap = cap;
        } else {
          // Exhaustiveness check for all other capabilities.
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
            case "physics.thruster":
            case "physics.spring":
            case "physics.joint":
            case "electromagnetism.charge":
            case "chemistry.molecularBond":
            case "chemistry.ljParticle":
            case "quantum.wavePacket":
            case "relativity.frame":
            case "logic.rules":
            case "physics.forceField":
            case "visual.trajectoryTrail":
            case "visual.measurementLabel":
            case "visual.divergenceIndicator":
            case "visual.referenceLine":
            case "simulation.causalModel":
            case "visual.graph":
            case "audio.oscillatorBank":
              break;
            default:
              assertNever(cap as never);
          }
        }
      }
      
      if (rbCap) {
        if (!this.bodies.has(entityId)) {
          logger.debug('world', 'physics.createBody', { entityId });
          this.createBody(entityId, (entity as any).transform, rbCap, collCap);
        } else {
          const body = this.bodies.get(entityId);
          if (body && (entity as any).transform) {
            const rootTransform = (entity as any).transform;
            if (rootTransform.position) {
              body.setTranslation({ x: rootTransform.position[0], y: rootTransform.position[1], z: rootTransform.position[2] }, true);
            }
            if (rootTransform.rotation?.type === "quaternion") {
              const q = rootTransform.rotation.value;
              body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
            }
            if ((rbCap as any).linearVelocity) {
              body.setLinvel({ x: (rbCap as any).linearVelocity[0], y: (rbCap as any).linearVelocity[1], z: (rbCap as any).linearVelocity[2] }, true);
            }
            if ((rbCap as any).angularVelocity) {
              body.setAngvel({ x: (rbCap as any).angularVelocity[0], y: (rbCap as any).angularVelocity[1], z: (rbCap as any).angularVelocity[2] }, true);
            }
          }
        }
      } else if (collCap) {
        throw new Error(`Entity ${entityId} has a collider but no rigid body.`);
      }
    }

    // Second pass: Create joints now that all bodies exist
    for (const [entityId, entity] of Object.entries(entitiesMap || {})) {
      for (const cap of (entity as any).capabilities || []) {
        if (cap.type === "physics.joint") {
          const jointId = `${entityId}:${cap.id}`;
          if (!this.joints.has(jointId)) {
            const bodyA = this.bodies.get(entityId);
            const bodyB = this.bodies.get(cap.targetEntityId);
            
            if (bodyA && bodyB) {
              const anchorA = cap.localAnchor ? { x: cap.localAnchor[0], y: cap.localAnchor[1], z: cap.localAnchor[2] } : { x: 0, y: 0, z: 0 };
              const anchorB = cap.targetAnchor ? { x: cap.targetAnchor[0], y: cap.targetAnchor[1], z: cap.targetAnchor[2] } : { x: 0, y: 0, z: 0 };
              const axisA = cap.axis ? { x: cap.axis[0], y: cap.axis[1], z: cap.axis[2] } : { x: 0, y: 1, z: 0 };
              
              let jointParams;
              if (cap.jointType === "revolute") {
                jointParams = this.RAPIER.JointData.revolute(anchorA, anchorB, axisA);
              } else if (cap.jointType === "prismatic") {
                jointParams = this.RAPIER.JointData.prismatic(anchorA, anchorB, axisA);
              } else if (cap.jointType === "spherical") {
                jointParams = this.RAPIER.JointData.spherical(anchorA, anchorB);
              } else {
                // fixed
                jointParams = this.RAPIER.JointData.fixed(
                  anchorA, { w: 1, x: 0, y: 0, z: 0 }, 
                  anchorB, { w: 1, x: 0, y: 0, z: 0 }
                );
              }
              
              const joint = this.world.createImpulseJoint(jointParams, bodyA, bodyB, true);
              this.joints.set(jointId, joint);
            }
          }
        }
      }
    }
  }

  private createBody(entityId: string, rootTransform: any, rbCap: RigidBodyCapability, collCap?: ColliderCapability) {
    const bodyDesc = rbCap.isStatic 
      ? this.RAPIER.RigidBodyDesc.fixed() 
      : this.RAPIER.RigidBodyDesc.dynamic();

    if (!rbCap.isStatic) {
      bodyDesc.setCcdEnabled(true);
    }

    // Apply entity root transform
    if (rootTransform?.position) {
      bodyDesc.setTranslation(rootTransform.position[0], rootTransform.position[1], rootTransform.position[2]);
    }

    if (rootTransform?.rotation) {
      if (rootTransform.rotation.type === "quaternion") {
        const q = rootTransform.rotation.value;
        bodyDesc.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
      } else {
        throw new Error(`Invalid canonical document: rotation is not a quaternion on entity ${entityId}`);
      }
    }

    const body = this.world.createRigidBody(bodyDesc);

    if ((rbCap as any).linearVelocity) {
      const lv = (rbCap as any).linearVelocity;
      body.setLinvel({ x: lv[0], y: lv[1], z: lv[2] }, true);
    }

    if ((rbCap as any).angularVelocity) {
      const av = (rbCap as any).angularVelocity;
      body.setAngvel({ x: av[0], y: av[1], z: av[2] }, true);
    }

    if (rbCap.gravityScale !== undefined) {
      body.setGravityScale(rbCap.gravityScale, true);
    }
    this.bodies.set(entityId, body);

    // Point-mass representation for dynamic bodies specified without a spatial collider
    if (!rbCap.isStatic && rbCap.massKg !== undefined && rbCap.massKg > 0 && !collCap) {
      const pointRadius = 0.001; // 1mm reference radius for point-mass inertia
      const volume = (4 / 3) * Math.PI * Math.pow(pointRadius, 3);
      const sensorDesc = this.RAPIER.ColliderDesc.ball(pointRadius).setSensor(true);
      sensorDesc.setDensity(rbCap.massKg / volume);
      this.world.createCollider(sensorDesc, body);
    }

    // Create collider if present
    if (collCap) {
      let colliderDesc: RAPIER.ColliderDesc | null = null;
      const shape = collCap.shape;

      if (shape.type === "box" && shape.sizeMeters) {
        colliderDesc = this.RAPIER.ColliderDesc.cuboid(shape.sizeMeters[0]/2, shape.sizeMeters[1]/2, shape.sizeMeters[2]/2);
      } else if (shape.type === "sphere" && (shape.radiusMeters || shape.sizeMeters)) {
        const radius = shape.radiusMeters ?? (shape.sizeMeters ? shape.sizeMeters[0]/2 : 0.5);
        colliderDesc = this.RAPIER.ColliderDesc.ball(radius);
      } else if (shape.type === "cylinder") {
        const halfHeight = shape.sizeMeters ? shape.sizeMeters[1]/2 : 1;
        const radius = shape.radiusMeters ?? (shape.sizeMeters ? shape.sizeMeters[0]/2 : 0.5);
        colliderDesc = this.RAPIER.ColliderDesc.cylinder(halfHeight, radius);
      } else {
        throw new Error(`Missing dimensions for collider on entity ${entityId}`);
      }

      if (colliderDesc) {
        let volume = 1.0;
        if (shape.type === "box" && shape.sizeMeters) {
          volume = shape.sizeMeters[0] * shape.sizeMeters[1] * shape.sizeMeters[2];
        } else if (shape.type === "sphere" && (shape.radiusMeters || shape.sizeMeters)) {
          const r = shape.radiusMeters ?? (shape.sizeMeters ? shape.sizeMeters[0] / 2 : 0.5);
          volume = (4 / 3) * Math.PI * r * r * r;
        } else if (shape.type === "cylinder") {
          const r = shape.radiusMeters ?? (shape.sizeMeters ? shape.sizeMeters[0] / 2 : 0.5);
          const h = shape.sizeMeters ? shape.sizeMeters[1] : 2;
          volume = Math.PI * r * r * h;
        }

        if (rbCap && rbCap.massKg !== undefined && rbCap.massKg > 0 && volume > 1e-8) {
          colliderDesc.setDensity(rbCap.massKg / volume);
        }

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

  public step(deltaSeconds: number): void {
    if (!this.world) return;
    const totalDt = deltaSeconds > 0 ? deltaSeconds : 1 / 60;
    this.totalTimeSeconds += totalDt;
    const substeps = totalDt > 0.011 ? 24 : 1;
    const dt = totalDt / substeps;
    this.world.timestep = dt;

    for (let stepIdx = 0; stepIdx < substeps; stepIdx++) {
      for (const body of this.bodies.values()) {
        if (!body.isFixed()) {
          body.resetForces(true);
          body.resetTorques(true);
        }
      }

      // Apply active mouse drag spring forces
      for (const [entId, dragInfo] of this.mouseDragTargets.entries()) {
        const body = this.bodies.get(entId);
        if (body && !body.isFixed()) {
          const pos = body.translation();
          const vel = body.linvel();
          const [tx, ty, tz] = dragInfo.targetPoint;
          const k = dragInfo.stiffness || 350;
          const damping = 20;
          const fx = k * (tx - pos.x) - damping * vel.x;
          const fy = k * (ty - pos.y) - damping * vel.y;
          const fz = k * (tz - pos.z) - damping * vel.z;
          body.addForce({ x: fx, y: fy, z: fz }, true);
          const ang = body.angvel();
          body.setAngvel({ x: ang.x * 0.1, y: ang.y * 0.1, z: ang.z * 0.1 }, true);
        }
      }

      if (this.document && this.document.entities) {

        for (const [entityId, entity] of Object.entries(this.document.entities)) {
          if (!entity.capabilities) continue;
          const body = this.bodies.get(entityId);

          for (const cap of entity.capabilities) {
            if (cap.type === "physics.thruster" && body && !body.isFixed()) {
              const thruster = cap as ThrusterCapability;
              if (thruster.active === false) continue;

              const F_mag = thruster.forceMagnitudeN;
              if (F_mag <= 0) continue;

              const [dx, dy, dz] = thruster.direction;
              const len = Math.hypot(dx, dy, dz);
              if (len < 1e-8) continue;

              const dirLocal: [number, number, number] = [dx / len, dy / len, dz / len];
              const localQuat = getQuaternionFromRotation(thruster.localTransform?.rotation);
              const dirWithLocal = rotateVectorByQuaternion(dirLocal, localQuat);

              const bodyRot = body.rotation();
              const dirWorld = rotateVectorByQuaternion(dirWithLocal, bodyRot);

              const forceWorld = {
                x: dirWorld[0] * F_mag,
                y: dirWorld[1] * F_mag,
                z: dirWorld[2] * F_mag
              };

              const pos = body.translation();
              let pointWorld = { x: pos.x, y: pos.y, z: pos.z };

              const localPos = thruster.localTransform?.position;
              const hasOffset = localPos && (Math.abs(localPos[0]) > 1e-6 || Math.abs(localPos[1]) > 1e-6 || Math.abs(localPos[2]) > 1e-6);
              if (hasOffset && localPos) {
                const offsetWorld = rotateVectorByQuaternion(localPos, bodyRot);
                pointWorld = {
                  x: pos.x + offsetWorld[0],
                  y: pos.y + offsetWorld[1],
                  z: pos.z + offsetWorld[2]
                };
              }

              if (thruster.mode === "impulse") {
                if (stepIdx === 0) {
                  const impulseWorld = {
                    x: forceWorld.x * totalDt,
                    y: forceWorld.y * totalDt,
                    z: forceWorld.z * totalDt
                  };
                  if (hasOffset) {
                    body.applyImpulseAtPoint(impulseWorld, pointWorld, true);
                  } else {
                    body.applyImpulse(impulseWorld, true);
                  }
                }
              } else {
                if (hasOffset) {
                  body.addForceAtPoint(forceWorld, pointWorld, true);
                } else {
                  body.addForce(forceWorld, true);
                }
              }
            } else if (cap.type === "logic.rules" && body && !body.isFixed() && this.runtime) {
              const rulesCap = cap as any; // LogicRulesCapability
              for (const rule of rulesCap.rules || []) {
                let triggered = false;
                if (rule.trigger.type === "input.keyDown") {
                  triggered = this.runtime.isKeyDown(rule.trigger.key);
                } else if (rule.trigger.type === "input.keyPress") {
                  // Only trigger on the first substep if it was just pressed this frame
                  triggered = stepIdx === 0 && this.runtime.wasKeyPressed(rule.trigger.key);
                } else if (rule.trigger.type === "physics.collision") {
                  // Not fully implemented yet, would need contact events
                  triggered = false; 
                }

                if (triggered) {
                  const action = rule.action;
                  if (action.type === "physics.applyForce") {
                    let vec = { x: action.vector[0], y: action.vector[1], z: action.vector[2] };
                    if (action.isLocal) {
                       const v = rotateVectorByQuaternion([vec.x, vec.y, vec.z], body.rotation());
                       vec = { x: v[0], y: v[1], z: v[2] };
                    }
                    body.addForce(vec, true);
                  } else if (action.type === "physics.applyImpulse" && stepIdx === 0) {
                    // Impulses only applied once per frame, not per substep
                    let vec = { x: action.vector[0], y: action.vector[1], z: action.vector[2] };
                    if (action.isLocal) {
                       const v = rotateVectorByQuaternion([vec.x, vec.y, vec.z], body.rotation());
                       vec = { x: v[0], y: v[1], z: v[2] };
                    }
                    body.applyImpulse(vec, true);
                  } else if (action.type === "physics.setVelocity" && stepIdx === 0) {
                    body.setLinvel({ x: action.vector[0], y: action.vector[1], z: action.vector[2] }, true);
                  }
                }
              }
            } else if (cap.type === "physics.spring" && body) {
              // Bypass spring calculation while entityId is actively being mouse-dragged
              // to prevent spring vs pointer tug-of-war oscillations and chaotic torques
              if (this.mouseDragTargets.has(entityId)) continue;

              const spring = cap as SpringCapability;
              const targetId = spring.targetEntityId;
              const bodyA = body;

              let pB = { x: 0, y: 0, z: 0 };
              let bodyB: RAPIER.RigidBody | undefined;

              if (targetId) {
                if (targetId === entityId) continue;
                bodyB = this.bodies.get(targetId);
                if (!bodyB) continue;

                const posB = bodyB.translation();
                pB = { x: posB.x, y: posB.y, z: posB.z };
                if (spring.targetAnchorPoint) {
                  const offsetWorldB = rotateVectorByQuaternion(spring.targetAnchorPoint, bodyB.rotation());
                  pB = { x: posB.x + offsetWorldB[0], y: posB.y + offsetWorldB[1], z: posB.z + offsetWorldB[2] };
                }
              } else if (spring.targetPoint) {
                pB = { x: spring.targetPoint[0], y: spring.targetPoint[1], z: spring.targetPoint[2] };
              } else {
                continue;
              }

              const posA = bodyA.translation();
              let pA = { x: posA.x, y: posA.y, z: posA.z };
              const anchorA = spring.connectedAnchorPoint || spring.localTransform?.position;
              if (anchorA) {
                const offsetWorldA = rotateVectorByQuaternion(anchorA, bodyA.rotation());
                pA = { x: posA.x + offsetWorldA[0], y: posA.y + offsetWorldA[1], z: posA.z + offsetWorldA[2] };
              }

              const dx = pB.x - pA.x;
              const dy = pB.y - pA.y;
              const dz = pB.z - pA.z;

              const L = Math.hypot(dx, dy, dz);
              if (L < 1e-8) continue;

              const dHat = [dx / L, dy / L, dz / L];

              const velA = bodyA.linvel();
              const velB = bodyB ? bodyB.linvel() : { x: 0, y: 0, z: 0 };
              const vRel = [velB.x - velA.x, velB.y - velA.y, velB.z - velA.z];

              const vRelDotD = vRel[0] * dHat[0] + vRel[1] * dHat[1] + vRel[2] * dHat[2];

              const deltaL = L - spring.restLengthMeters;
              let fTotalMag = spring.stiffness * deltaL + spring.damping * vRelDotD;
              const MAX_SPRING_FORCE = 1e8;
              if (Math.abs(fTotalMag) > MAX_SPRING_FORCE) {
                fTotalMag = Math.sign(fTotalMag) * MAX_SPRING_FORCE;
              }

              const forceA = {
                x: fTotalMag * dHat[0],
                y: fTotalMag * dHat[1],
                z: fTotalMag * dHat[2]
              };

              const forceB = {
                x: -forceA.x,
                y: -forceA.y,
                z: -forceA.z
              };

              if (!bodyA.isFixed()) {
                if (anchorA) {
                  bodyA.addForceAtPoint(forceA, pA, true);
                } else {
                  bodyA.addForce(forceA, true);
                }
              }
              if (bodyB && !bodyB.isFixed()) {
                if (spring.targetAnchorPoint) {
                  bodyB.addForceAtPoint(forceB, pB, true);
                } else {
                  bodyB.addForce(forceB, true);
                }
              }
            } else if (cap.type === "physics.forceField") {
              const ff = cap as any;
              const expr = ff.forceExpression || {};
              const targetId = ff.targetEntityId;

              // Apply to specified target, or all dynamic bodies if targetEntityId is omitted
              const targetBodies: { id: string; body: RAPIER.RigidBody }[] = [];
              if (targetId) {
                const b = this.bodies.get(targetId);
                if (b && !b.isFixed()) targetBodies.push({ id: targetId, body: b });
              } else {
                for (const [bId, b] of Array.from(this.bodies.entries())) {
                  if (!b.isFixed()) targetBodies.push({ id: bId, body: b });
                }
              }

              for (const { body: targetBody } of targetBodies) {
                const pos = targetBody.translation();
                const vel = targetBody.linvel();
                const speed = Math.hypot(vel.x, vel.y, vel.z);
                const mass = targetBody.mass() || 1.0;

                // Build context from live body state + custom parameters from the owning entity
                const ownerCustomParams = this.getEntityCustomParams(entityId);
                const ctx = {
                  x: pos.x,
                  y: pos.y,
                  z: pos.z,
                  vx: vel.x,
                  vy: vel.y,
                  vz: vel.z,
                  speed,
                  mass,
                  m: mass,
                  t: this.totalTimeSeconds,
                  fluidDensity: ownerCustomParams.fluidDensity ?? 1000,
                  displacedVolume: ownerCustomParams.displacedVolume ?? 1.0,
                  gravity_abs: Math.abs(this.world.gravity.y),
                  ...ownerCustomParams
                };

                const fx = expr.x ? evaluatePhysicsExpression(expr.x, ctx) : 0;
                const fy = expr.y ? evaluatePhysicsExpression(expr.y, ctx) : 0;
                const fz = expr.z ? evaluatePhysicsExpression(expr.z, ctx) : 0;

                if (fx !== 0 || fy !== 0 || fz !== 0) {
                  targetBody.addForce({ x: fx, y: fy, z: fz }, true);
                }
              }
            }
          }
        }
      }

      this.world.step();
    }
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

  public getPhysicsState(entityId: string): EntityPhysicsState | undefined {
    const body = this.bodies.get(entityId);
    if (!body) return undefined;

    const pos = body.translation();
    const rot = body.rotation();
    const linvel = body.linvel();
    const angvel = body.angvel();

    return {
      position: [pos.x, pos.y, pos.z],
      rotation: [rot.x, rot.y, rot.z, rot.w],
      linearVelocity: [linvel.x, linvel.y, linvel.z],
      angularVelocity: [angvel.x, angvel.y, angvel.z]
    };
  }

  public setPhysicsState(entityId: string, state: EntityPhysicsState): void {
    const body = this.bodies.get(entityId);
    if (!body) return;

    body.setTranslation({ x: state.position[0], y: state.position[1], z: state.position[2] }, true);
    body.setRotation({ x: state.rotation[0], y: state.rotation[1], z: state.rotation[2], w: state.rotation[3] }, true);
    body.setLinvel({ x: state.linearVelocity[0], y: state.linearVelocity[1], z: state.linearVelocity[2] }, true);
    body.setAngvel({ x: state.angularVelocity[0], y: state.angularVelocity[1], z: state.angularVelocity[2] }, true);
  }

  public resetForces(entityId: string): void {
    const body = this.bodies.get(entityId);
    if (!body) return;

    body.resetForces(true);
    body.resetTorques(true);
  }

  public applyCommand(command: WorldCommand): void {
    if (command.type === "interaction.commit") {
      if (command.result.property === "friction" && typeof command.result.value === "number") {
        this.setFriction(command.targetEntityId, command.result.value);
      }
    } else if (command.type === "entity.update") {
      const body = this.bodies.get(command.entityId);
      if (body) {
        const documentEntities = this.document?.entities;
        const entityMap = Array.isArray(documentEntities)
          ? Object.fromEntries(documentEntities.map(e => [e.id, e]))
          : documentEntities;
        const entity = entityMap?.[command.entityId];
        if (entity?.transform?.position) {
          const p = entity.transform.position;
          body.setTranslation({ x: p[0], y: p[1], z: p[2] }, true);
        }
        if (entity?.transform?.rotation?.type === "quaternion") {
          const q = entity.transform.rotation.value;
          body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
        }
      }
    }
  }

  public setFriction(entityId: string, friction: number): void {
    const collider = this.colliders.get(entityId);
    if (collider) {
      collider.setFriction(friction);
    }
  }

  public setMouseDragTarget(entityId: string, targetPoint: [number, number, number], stiffness = 350): void {
    this.mouseDragTargets.set(entityId, { targetPoint, stiffness });
  }

  public clearMouseDragTarget(entityId: string): void {
    this.mouseDragTargets.delete(entityId);
  }

  public getMouseDragTarget(entityId: string): [number, number, number] | undefined {
    const target = this.mouseDragTargets.get(entityId);
    return target ? target.targetPoint : undefined;
  }

  public beginDirectManipulation(entityId: string): boolean {
    const body = this.bodies.get(entityId);
    if (!body || !body.isDynamic()) return false;

    const position = body.translation();
    const targetPoint: [number, number, number] = [position.x, position.y, position.z];
    this.directManipulations.set(entityId, {
      originalBodyType: body.bodyType(),
      targetPoint
    });
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    body.resetForces(true);
    body.resetTorques(true);
    body.setBodyType(this.RAPIER.RigidBodyType.KinematicPositionBased, true);
    body.setNextKinematicTranslation({ x: position.x, y: position.y, z: position.z });
    return true;
  }

  public updateDirectManipulation(entityId: string, targetPoint: [number, number, number]): void {
    const body = this.bodies.get(entityId);
    const manipulation = this.directManipulations.get(entityId);
    if (!body || !manipulation) return;

    manipulation.targetPoint = [...targetPoint];
    body.setNextKinematicTranslation({ x: targetPoint[0], y: targetPoint[1], z: targetPoint[2] });
  }

  public endDirectManipulation(entityId: string, releaseVelocity: [number, number, number]): void {
    const body = this.bodies.get(entityId);
    const manipulation = this.directManipulations.get(entityId);
    if (!body || !manipulation) return;

    const [x, y, z] = manipulation.targetPoint;
    body.setTranslation({ x, y, z }, true);
    body.setBodyType(manipulation.originalBodyType, true);
    body.setLinvel({ x: releaseVelocity[0], y: releaseVelocity[1], z: releaseVelocity[2] }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    body.resetForces(true);
    body.resetTorques(true);
    this.directManipulations.delete(entityId);
  }

  public getDirectManipulationTarget(entityId: string): [number, number, number] | undefined {
    const target = this.directManipulations.get(entityId)?.targetPoint;
    return target ? [...target] : undefined;
  }

  public reset(): void {
    this.mouseDragTargets.clear();
    this.directManipulations.clear();
    this.bodies.clear();
    this.colliders.clear();
    this.joints.clear();
    this.totalTimeSeconds = 0;
    if (this.world) {
        this.world.free();
    }
    this.world = new this.RAPIER.World({ x: 0.0, y: -9.81, z: 0.0 });
  }

  public dispose(): void {
    this.mouseDragTargets.clear();
    this.directManipulations.clear();
    this.bodies.clear();
    this.colliders.clear();
    this.joints.clear();
    if (this.world) {
      this.world.free();
    }
  }
}
