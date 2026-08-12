import { CanonicalWorldDocument } from "../../core/document/schema";
import { WorldCommand as CommandSchema } from "../../core/commands/schema";

export interface RuntimeTransform {
  position: [number, number, number];
  rotation: [number, number, number, number]; // quaternion
}

export interface EntityPhysicsState {
  position: [number, number, number];
  rotation: [number, number, number, number]; // quaternion [x, y, z, w]
  linearVelocity: [number, number, number];
  angularVelocity: [number, number, number];
}

export interface PhysicsAdapter {
  initialize(): Promise<void>;
  reconcile(document: CanonicalWorldDocument): void;
  step(deltaSeconds: number): void;
  getTransform(entityId: string): RuntimeTransform | undefined;
  getVelocity(entityId: string): [number, number, number] | undefined;
  getPhysicsState(entityId: string): EntityPhysicsState | undefined;
  setPhysicsState(entityId: string, state: EntityPhysicsState): void;
  resetForces(entityId: string): void;
  applyCommand(command: CommandSchema): void;
  setFriction?(entityId: string, friction: number): void;
  setMouseDragTarget?(entityId: string, targetPoint: [number, number, number], stiffness?: number): void;
  clearMouseDragTarget?(entityId: string): void;
  getMouseDragTarget?(entityId: string): [number, number, number] | undefined;
  /** Temporarily holds a dynamic body as a collision-aware kinematic body. */
  beginDirectManipulation?(entityId: string): boolean;
  updateDirectManipulation?(entityId: string, targetPoint: [number, number, number]): void;
  endDirectManipulation?(entityId: string, releaseVelocity: [number, number, number]): void;
  getDirectManipulationTarget?(entityId: string): [number, number, number] | undefined;
  setRuntime?(runtime: any): void;
  reset(): void;
  dispose(): void;
}

