import { CanonicalWorldDocument, ModuleInstallation, EntityDefinition } from "../document/schema";
import { migrateWorldDocument, validateWorldDocument, normalizeWorldDocument, validateSemanticCompatibility } from "../document/pipeline";
import { ObservableGraph } from "../observables/ObservableGraph";
import { CommandBus } from "../commands/CommandBus";
import { PhysicsAdapter } from "../../adapters/physics/PhysicsAdapter";
import { RapierPhysicsAdapter } from "../../adapters/physics/RapierPhysicsAdapter";
import { FrictionMapPhysicsAdapter } from "../../adapters/physics/FrictionMapPhysicsAdapter";
import { WorldCommand, CommittedTransaction, CommandPreview } from "../commands/schema";
import { GravityModule } from "../../modules/gravity/GravityModule";
import { PotentialEnergyModule } from "../../modules/potential-energy/PotentialEnergyModule";
import { KineticEnergyLens } from "../../modules/kinetic-energy/KineticEnergyLens";
import { InclinedPlaneModule } from "../../modules/inclined-plane/InclinedPlaneModule";
import { FrictionPaintingModule } from "../../modules/friction-painting/FrictionPaintingModule";
import { VelocityVectorLens } from "../../modules/velocity-vector/VelocityVectorLens";
import { ChallengeLens } from "../../modules/challenge/ChallengeLens";
import { ModuleDefinition } from "../modules/schema";
import { v4 as uuidv4 } from 'uuid';

export const ModuleRegistry: Record<string, ModuleDefinition> = {
  "core.gravity": GravityModule,
  "physics.energy.potential": PotentialEnergyModule,
  "physics.energy.kinetic": KineticEnergyLens,
  "environment.inclinedPlane": InclinedPlaneModule,
  "interaction.frictionPainting": FrictionPaintingModule,
  "lens.velocityVector": VelocityVectorLens,
  "lens.challenge": ChallengeLens
};

export interface DiagnosticResult {
  valid: boolean;
  errors: string[];
}

export interface WorldLoadResult {
  success: boolean;
  errors?: string[];
  runtime?: WorldRuntime;
}

export class WorldRuntime {
  public document: CanonicalWorldDocument;
  public observables: ObservableGraph;
  public commands: CommandBus;
  public physics?: PhysicsAdapter;
  
  private lastTime: number = 0;
  private accumulator: number = 0;
  private readonly fixedTimeStep = 1 / 60;
  private _isRunning: boolean = false;
  private animationFrameId?: number;

  public constructor(initialDocument: CanonicalWorldDocument) {
    // We already passed a deeply-cloned canonical document from the pipeline
    this.document = initialDocument;
    this.observables = new ObservableGraph();
    this.commands = new CommandBus();
    
    this.commands.subscribe(this.handleTransaction.bind(this));
    
    this.initializeObservables();
    this.initializeModules();
  }

  // Atomic Factory Method
  public static async create(document: CanonicalWorldDocument): Promise<WorldRuntime> {
    const runtime = new WorldRuntime(document);
    
    // Initialize adapters (in this architecture, physics is a required subsystem)
    const basePhysics = new RapierPhysicsAdapter();
    const physics = new FrictionMapPhysicsAdapter(basePhysics);
    await physics.initialize();
    physics.reconcile(document);
    
    runtime.physics = physics;
    
    return runtime;
  }

  // Validates projection parity
  public validateProjectionParity(): DiagnosticResult {
    const errors: string[] = [];
    if (!this.physics) {
      errors.push("Missing physics adapter.");
      return { valid: false, errors };
    }

    // Every physical capability should have a corresponding body
    for (const [entityId, val] of Object.entries(this.document.entities)) {
      const entity = val as EntityDefinition;
      const hasPhysics = entity.capabilities.some((c: any) => c.type === "physics.rigidBody");
      if (hasPhysics) {
        const t = this.physics.getTransform(entityId);
        if (!t) {
          errors.push(`Projection Error: Authored entity ${entityId} with physics capability has no projected rigid body in physics adapter.`);
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  public setPhysicsAdapter(adapter: PhysicsAdapter) {
    this.physics = adapter;
    this.physics.reconcile(this.document);
  }

  private initializeObservables() {
    if (this.document.observables) {
      for (const obs of this.document.observables) {
        let initialValue: unknown = 0;
        if (obs.id === "skateboard-1.mass") initialValue = 2.5;
        if (obs.id === "skateboard-1.position") initialValue = [0, 1, 0];
        if (obs.id === "skateboard-1.velocity") initialValue = [0, 0, 0];
        this.observables.register(obs as any, initialValue);
      }
    }
  }

  private initializeModules() {
    if (this.document.installedModules) {
      for (const installed of this.document.installedModules) {
        this.installModuleLogic(installed);
      }
    }
  }

  public previewCommand(command: WorldCommand): CommandPreview {
    if (command.type === "module.install") {
      const def = ModuleRegistry[command.moduleId];
      if (!def) return { valid: false, willAdd: { observables: [], presentations: [], uiPanels: [] }, conflicts: [`Module ${command.moduleId} not found`], warnings: [] };

      let resolvedBindings: Record<string, string> = { ...command.bindings };
      let conflicts: string[] = [];
      let warnings: string[] = [];

      if (command.bindingMode === "suggest" || command.bindingMode === "automatic") {
         const entities = Object.values(this.document.entities) as EntityDefinition[];
         const matches = entities.filter((e: EntityDefinition) => 
           def.requires.every(req => 
             (req.capability && e.capabilities.some((c: any) => c.type === req.capability)) ||
             (req.affordance && e.affordances?.some((a: any) => a.type === req.affordance))
           )
         );

         if (matches.length === 1 && command.bindingMode === "automatic") {
           const key = Object.keys(command.bindings)[0] || "target"; 
           resolvedBindings[key] = matches[0].id;
         } else if (matches.length > 1 && command.bindingMode === "automatic") {
           conflicts.push("Ambiguous binding: multiple entities match requirements.");
         }
      }

      const willAddObservables = def.derives?.map(d => {
        let id = d.id;
        for (const [k, v] of Object.entries(resolvedBindings)) {
          id = id.replace(`{${k}Id}`, v);
        }
        return id;
      }) || [];

      const willAddPresentations = def.presentations?.map(p => p.id) || [];

      return {
        valid: conflicts.length === 0,
        installation: {
          moduleId: command.moduleId,
          bindings: resolvedBindings
        },
        willAdd: {
          observables: willAddObservables,
          presentations: willAddPresentations,
          uiPanels: def.moduleClass === 'lens' ? [`${command.moduleId}-panel`] : []
        },
        conflicts,
        warnings
      };
    }
    
    return { valid: true, willAdd: { observables: [], presentations: [], uiPanels: [] }, conflicts: [], warnings: [] };
  }

  public dispatchCommand(command: WorldCommand) {
    if (command.type === "module.install") {
      const preview = this.previewCommand(command);
      if (!preview.valid) {
        throw new Error(`Command validation failed: ${preview.conflicts.join(', ')}`);
      }
      
      const installationId = `inst-${uuidv4()}`;
      
      const inverse: WorldCommand = {
        type: "module.uninstall",
        installationId
      };
      
      const resolvedCommand: WorldCommand = {
        ...command,
        bindings: preview.installation?.bindings || command.bindings
      };

      this.commands.commit(resolvedCommand, inverse);
      
    } else if (command.type === "interaction.commit") {
      const inverse: WorldCommand = {
        type: "interaction.commit",
        interactionId: command.interactionId,
        targetEntityId: command.targetEntityId,
        reads: command.reads,
        writes: command.writes,
        result: {
          property: command.result.property,
          value: command.result.previousValue ?? command.result.value,
          previousValue: command.result.value,
          color: command.result.color
        }
      };
      this.commands.commit(command, inverse);
    } else {
       this.commands.commit(command, { type: "parameter.set", observableId: "dummy", value: 0 });
    }
  }

  private handleTransaction(transaction: CommittedTransaction, isUndo: boolean) {
    const action = isUndo ? transaction.inverse : transaction.command;
    
    if (!('type' in action)) return;

    if (action.type === "parameter.set") {
      const setCmd = action as any;
      this.observables.set(setCmd.observableId, setCmd.value, "user");
    } else if (action.type === "module.install") {
      const inverseCmd = transaction.inverse as any;
      if (!('type' in inverseCmd) || inverseCmd.type !== "module.uninstall") return;
      
      const installCmd = action as any;
      const installation: ModuleInstallation = {
        installationId: String(inverseCmd.installationId),
        moduleId: String(installCmd.moduleId),
        moduleVersion: String(installCmd.moduleVersion),
        bindings: (installCmd.bindings || {}) as Record<string, string>,
        configuration: (installCmd.configuration || {}) as Record<string, unknown>,
        installedAtRevision: transaction.afterRevision,
        owns: { observables: [], presentations: [], interactions: [], challenges: [] }
      };

      if ((transaction as any).author) {
        (installation as any).author = (transaction as any).author;
      }

      this.document.installedModules = this.document.installedModules || [];
      this.document.installedModules.push(installation);
      this.installModuleLogic(installation);
      
    } else if (action.type === "module.uninstall") {
      if (this.document.installedModules) {
        const idx = this.document.installedModules.findIndex(m => m.installationId === action.installationId);
        if (idx !== -1) {
          const installation = this.document.installedModules[idx];
          this.uninstallModuleLogic(installation);
          this.document.installedModules.splice(idx, 1);
        }
      }
    } else if (action.type === "interaction.commit") {
      const interactCmd = action as any;
      const entity = this.document.entities[interactCmd.targetEntityId] as EntityDefinition | undefined;
      if (entity && entity.capabilities && interactCmd.result) {
        if (interactCmd.result.property === "friction") {
          const collider = entity.capabilities.find((c: any) => c.type === "physics.collider");
          if (collider && collider.type === "physics.collider") {
            collider.friction = interactCmd.result.value as number;
          }
        }
        if (interactCmd.result.property === "frictionMapPatch") {
          const surfaceMap = entity.capabilities.find((c: any) => c.type === "surface.frictionMap") as any;
          if (surfaceMap && surfaceMap.resolution) {
            const [w, h] = surfaceMap.resolution;
            if (!surfaceMap.data) {
              surfaceMap.data = new Array(w * h).fill(surfaceMap.defaultFriction ?? 0.05);
            }
            const { u, v, value } = interactCmd.result;
            if (typeof u === 'number' && typeof v === 'number' && typeof value === 'number') {
              const px = Math.min(w - 1, Math.floor(u * w));
              const py = Math.min(h - 1, Math.floor(v * h));
              
              // Stamp brush (3x3 patch) for smooth visual & physics painting
              const radius = 2;
              for (let dx = -radius; dx <= radius; dx++) {
                for (let dy = -radius; dy <= radius; dy++) {
                  const nx = px + dx;
                  const ny = py + dy;
                  if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                    surfaceMap.data[ny * w + nx] = value;
                  }
                }
              }
            }
          }
        }
        if (interactCmd.result.color) {
          const visualMesh = entity.capabilities.find((c: any) => c.type === "visual.mesh");
          if (visualMesh && visualMesh.type === "visual.mesh") {
            visualMesh.color = interactCmd.result.color as string;
          }
        }
      }
    }
    
    if (this.physics && 'type' in action) {
      this.physics.applyCommand(action as WorldCommand);
    }
  }

  private installModuleLogic(installation: ModuleInstallation) {
    const def = ModuleRegistry[installation.moduleId];
    if (!def) return;

    if (def.derives) {
      for (const derived of def.derives) {
        let resolvedId = derived.id;
        let resolvedDeps = derived.dependencies ? [...derived.dependencies] : undefined;

        for (const [key, entityId] of Object.entries(installation.bindings)) {
           const targetStr = String(entityId);
           resolvedId = resolvedId
             .replace(new RegExp(`\\{${key}Id\\}`, 'g'), targetStr)
             .replace(new RegExp(`\\{${key}\\}`, 'g'), targetStr);
           if (resolvedDeps) {
             resolvedDeps = resolvedDeps.map(d => 
               d.replace(new RegExp(`\\{${key}Id\\}`, 'g'), targetStr)
                .replace(new RegExp(`\\{${key}\\}`, 'g'), targetStr)
             );
           }
        }

        try {
          this.observables.register({
            ...derived,
            id: resolvedId,
            dependencies: resolvedDeps,
            derive: (ctx) => {
              const mappedCtx = {
                get: (rawId: string) => {
                  let resolvedKey = rawId;
                  for (const [k, v] of Object.entries(installation.bindings)) {
                    const targetStr = String(v);
                    resolvedKey = resolvedKey
                      .replace(new RegExp(`\\{${k}Id\\}`, 'g'), targetStr)
                      .replace(new RegExp(`\\{${k}\\}`, 'g'), targetStr);
                  }

                  // 1. Direct match in graph or resolved dependencies
                  if (resolvedDeps?.includes(resolvedKey)) {
                    try { return ctx.get(resolvedKey); } catch (e) {}
                  }

                  // 2. Direct lookup in graph
                  try {
                    return ctx.get(resolvedKey);
                  } catch (e) {}

                  // 3. Fallback: match by suffix against resolved dependencies
                  const matchedDep = resolvedDeps?.find(d => d === resolvedKey || d.endsWith(`.${resolvedKey}`));
                  if (matchedDep) {
                    try { return ctx.get(matchedDep); } catch (e) {}
                  }

                  return undefined;
                }
              };
              return derived.derive ? derived.derive(mappedCtx as any) : undefined;
            }
          });
          
          installation.owns.observables.push(resolvedId);
        } catch (e) {
          console.warn(`Could not register derived observable ${resolvedId}`, e);
        }
      }
    }
  }

  private uninstallModuleLogic(installation: ModuleInstallation) {
    for (const obsId of installation.owns.observables) {
      this.observables.unregister(obsId);
    }
  }

  public start() {
    if (this._isRunning) return;
    this._isRunning = true;
    this.lastTime = performance.now();
    this.loop(performance.now());
  }

  public stop() {
    this._isRunning = false;
    if (this.animationFrameId !== undefined) {
      cancelAnimationFrame(this.animationFrameId);
    }
  }

  public get isRunning() {
    return this._isRunning;
  }

  private loop = (time: number) => {
    if (!this._isRunning) return;

    const delta = (time - this.lastTime) / 1000;
    this.lastTime = time;
    this.accumulator += delta;

    while (this.accumulator >= this.fixedTimeStep) {
      this.step(this.fixedTimeStep);
      this.accumulator -= this.fixedTimeStep;
    }

    this.animationFrameId = requestAnimationFrame(this.loop);
  };

  public step(deltaSeconds: number) {
    if (this.physics) {
      this.physics.step(deltaSeconds);
      
      const transform = this.physics.getTransform("skateboard-1");
      if (transform) {
        try {
          this.observables.set("skateboard-1.position", transform.position, "physics");
        } catch(e) {}
      }

      const velocity = (this.physics as any).getVelocity?.("skateboard-1");
      if (velocity) {
        try {
          this.observables.set("skateboard-1.velocity", velocity, "physics");
        } catch(e) {}
      }
    }
  }
}

// Atomic Loader Function
export async function replaceWorld(raw: unknown): Promise<WorldLoadResult> {
  try {
    const migrated = migrateWorldDocument(raw);
    const validated = validateWorldDocument(migrated);
    validateSemanticCompatibility(validated);
    
    const normalized = normalizeWorldDocument(validated);
    const candidate = await WorldRuntime.create(normalized.document);
    
    const diagnostics = candidate.validateProjectionParity();
    
    // Store diagnostics on runtime for UI
    (candidate as any).diagnostics = {
      notices: normalized.notices,
      parity: diagnostics
    };

    // Expose for playwright
    (window as any).__worldDiagnostics = (candidate as any).diagnostics;

    if (!diagnostics.valid) {
      candidate.stop();
      if (candidate.physics) candidate.physics.dispose();
      return { success: false, errors: diagnostics.errors };
    }
    
    return { success: true, runtime: candidate };
  } catch (err: any) {
    return { success: false, errors: [err.message] };
  }
}
