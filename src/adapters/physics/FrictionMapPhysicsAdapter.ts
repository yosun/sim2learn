import { PhysicsAdapter, RuntimeTransform, EntityPhysicsState } from "./PhysicsAdapter";
import { CanonicalWorldDocument, SurfaceMapCapability } from "../../core/document/schema";
import { WorldCommand } from "../../core/commands/schema";

export class FrictionMapPhysicsAdapter implements PhysicsAdapter {
  private inner: PhysicsAdapter;
  
  // Track surface maps
  private surfaceMaps = new Map<string, SurfaceMapCapability>();
  
  constructor(inner: PhysicsAdapter) {
    this.inner = inner;
  }

  public async initialize(): Promise<void> {
    await this.inner.initialize();
  }

  public setRuntime(runtime: any): void {
    this.inner.setRuntime?.(runtime);
  }

  private document?: CanonicalWorldDocument;

  public reconcile(document: CanonicalWorldDocument): void {
    this.document = document;
    this.surfaceMaps.clear();
    
    for (const [entityId, entity] of Object.entries(document.entities)) {
      for (const cap of entity.capabilities) {
        if (cap.type === "surface.frictionMap") {
          if (!cap.data && cap.resolution) {
            const [w, h] = cap.resolution;
            cap.data = new Array(w * h).fill(cap.defaultFriction ?? 0.05);
          }
          this.surfaceMaps.set(entityId, cap);
        }
      }
    }
    this.inner.reconcile(document);
  }

  public step(deltaSeconds: number): void {
    this.inner.step(deltaSeconds);
    
    if (!this.document) return;

    // Check if friction painting module is currently installed in the document
    const frictionModule = (this.document.installedModules || []).find(
      m => m.moduleId === "interaction.frictionPainting"
    );

    // If the module is uninstalled/turned off at runtime, skip dynamic friction sampling
    if (!frictionModule) return;

    // Target surface entity from module bindings (or default to any entity with surfaceMap)
    const targetSurfaceId = frictionModule.bindings?.target || Array.from(this.surfaceMaps.keys())[0];
    if (!targetSurfaceId) return;

    const surfaceMap = this.surfaceMaps.get(targetSurfaceId);
    if (!surfaceMap || !surfaceMap.data || !surfaceMap.resolution || !this.inner.setFriction) return;

    // Dynamically sample friction for all active dynamic rigid bodies in the world document
    for (const [entityId, entity] of Object.entries(this.document.entities)) {
      const rbCap = entity.capabilities.find(c => c.type === "physics.rigidBody") as any;
      if (rbCap && !rbCap.isStatic) {
        const transform = this.inner.getTransform(entityId);
        if (transform) {
          const x = transform.position[0];
          const z = transform.position[2];

          // Map position to 2D UV space [0, 1]
          const u = Math.max(0, Math.min(1, (x + 5) / 10));
          const v = Math.max(0, Math.min(1, (z + 5) / 10));

          const [width, height] = surfaceMap.resolution;
          const px = Math.min(width - 1, Math.floor(u * width));
          const py = Math.min(height - 1, Math.floor(v * height));

          const idx = py * width + px;
          const localFriction = surfaceMap.data[idx];

          if (typeof localFriction === 'number') {
            this.inner.setFriction(entityId, localFriction);
          }
        }
      }
    }
  }

  public getTransform(entityId: string): RuntimeTransform | undefined {
    return this.inner.getTransform(entityId);
  }

  public getVelocity(entityId: string): [number, number, number] | undefined {
    return this.inner.getVelocity(entityId);
  }

  public getPhysicsState(entityId: string): EntityPhysicsState | undefined {
    return this.inner.getPhysicsState(entityId);
  }

  public setPhysicsState(entityId: string, state: EntityPhysicsState): void {
    this.inner.setPhysicsState(entityId, state);
  }

  public resetForces(entityId: string): void {
    this.inner.resetForces(entityId);
  }

  public applyCommand(command: WorldCommand): void {
    // Intercept interaction.commit for friction map painting
    if (command.type === "interaction.commit" && command.targetEntityId) {
      const surfaceMap = this.surfaceMaps.get(command.targetEntityId);
      if (surfaceMap && command.result && command.result.property === "frictionMapPatch") {
         const { u, v, value } = command.result;
         if (u !== undefined && v !== undefined && typeof value === "number") {
           if (surfaceMap.resolution) {
             const [width, height] = surfaceMap.resolution;
             if (!surfaceMap.data) {
               surfaceMap.data = new Array(width * height).fill(surfaceMap.defaultFriction ?? 0.05);
             }
             const px = Math.min(width - 1, Math.floor(u * width));
             const py = Math.min(height - 1, Math.floor(v * height));
             
             const radius = 2;
             for (let dx = -radius; dx <= radius; dx++) {
               for (let dy = -radius; dy <= radius; dy++) {
                 const nx = px + dx;
                 const ny = py + dy;
                 if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                   surfaceMap.data[ny * width + nx] = value;
                 }
               }
             }
           }
         }
      }
    }
    this.inner.applyCommand(command);
  }

  public setFriction(entityId: string, friction: number): void {
    if (this.inner.setFriction) {
      this.inner.setFriction(entityId, friction);
    }
  }

  public beginDirectManipulation(entityId: string): boolean {
    return this.inner.beginDirectManipulation?.(entityId) ?? false;
  }

  public updateDirectManipulation(entityId: string, targetPoint: [number, number, number]): void {
    this.inner.updateDirectManipulation?.(entityId, targetPoint);
  }

  public endDirectManipulation(entityId: string, releaseVelocity: [number, number, number]): void {
    this.inner.endDirectManipulation?.(entityId, releaseVelocity);
  }

  public getDirectManipulationTarget(entityId: string): [number, number, number] | undefined {
    return this.inner.getDirectManipulationTarget?.(entityId);
  }

  public reset(): void {
    this.inner.reset();
  }

  public dispose(): void {
    this.inner.dispose();
  }
}
