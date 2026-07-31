import { CanonicalWorldDocument } from "../../core/document/schema";
import { WorldCommand as CommandSchema } from "../../core/commands/schema";

export interface RuntimeTransform {
  position: [number, number, number];
  rotation: [number, number, number, number]; // quaternion
}

export interface PhysicsAdapter {
  initialize(): Promise<void>;
  reconcile(document: CanonicalWorldDocument): void;
  step(deltaSeconds: number): void;
  getTransform(entityId: string): RuntimeTransform | undefined;
  applyCommand(command: CommandSchema): void;
  setFriction?(entityId: string, friction: number): void;
  reset(): void;
  dispose(): void;
}
