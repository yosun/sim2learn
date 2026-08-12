import { CanonicalWorldDocument, Vector3 } from "../../core/document/schema";
import { PhysicsAdapter } from "../physics/PhysicsAdapter";

export interface InputControlState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  boost: boolean;
}

export class InputControllerAdapter {
  private keysPressed = new Set<string>();
  private listenerAttached = false;

  private onKeyDown = (e: KeyboardEvent) => {
    // Ignore input if user is typing in an input element
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      return;
    }
    this.keysPressed.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysPressed.delete(e.code);
  };

  public attach(): void {
    if (this.listenerAttached || typeof window === "undefined") return;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    this.listenerAttached = true;
  }

  public detach(): void {
    if (!this.listenerAttached || typeof window === "undefined") return;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.keysPressed.clear();
    this.listenerAttached = false;
  }

  public getInputState(): InputControlState {
    return {
      forward: this.keysPressed.has("KeyW") || this.keysPressed.has("ArrowUp"),
      backward: this.keysPressed.has("KeyS") || this.keysPressed.has("ArrowDown"),
      left: this.keysPressed.has("KeyA") || this.keysPressed.has("ArrowLeft"),
      right: this.keysPressed.has("KeyD") || this.keysPressed.has("ArrowRight"),
      up: this.keysPressed.has("Space"),
      down: this.keysPressed.has("ShiftLeft") || this.keysPressed.has("ShiftRight"),
      boost: this.keysPressed.has("KeyE")
    };
  }

  public processInput(document: CanonicalWorldDocument, _physicsAdapter: PhysicsAdapter, forceMultiplier = 20): void {
    const input = this.getInputState();
    if (!input.forward && !input.backward && !input.left && !input.right && !input.up && !input.down) {
      return;
    }

    const mult = input.boost ? forceMultiplier * 2.5 : forceMultiplier;

    for (const [_entityId, entity] of Object.entries(document.entities)) {
      if (!entity.capabilities) continue;

      // Check if entity has physics.rigidBody and is controllable
      const hasRigidBody = entity.capabilities.some(c => c.type === "physics.rigidBody" && !c.isStatic);
      if (!hasRigidBody) continue;

      const steerForce: Vector3 = [0, 0, 0];
      if (input.forward) steerForce[2] -= mult;
      if (input.backward) steerForce[2] += mult;
      if (input.left) steerForce[0] -= mult;
      if (input.right) steerForce[0] += mult;
      if (input.up) steerForce[1] += mult;
      if (input.down) steerForce[1] -= mult;

      // Update thruster active state based on input key
      for (const cap of entity.capabilities) {
        if (cap.type === "physics.thruster" && cap.activationKey) {
          const isPressed = this.keysPressed.has(cap.activationKey);
          cap.active = isPressed;
        }
      }
    }
  }
}
