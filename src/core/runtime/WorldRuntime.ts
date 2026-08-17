import { CanonicalWorldDocument, ModuleInstallation, EntityDefinition } from "../document/schema";
import { migrateWorldDocument, validateWorldDocument, normalizeWorldDocument, validateSemanticCompatibility, NormalizationNotice } from "../document/pipeline";
import { ObservableGraph } from "../observables/ObservableGraph";
import { CommandBus } from "../commands/CommandBus";
import { PhysicsAdapter, EntityPhysicsState } from "../../adapters/physics/PhysicsAdapter";
import { RapierPhysicsAdapter } from "../../adapters/physics/RapierPhysicsAdapter";
import { FrictionMapPhysicsAdapter } from "../../adapters/physics/FrictionMapPhysicsAdapter";
import { WorldCommand, WorldCommandSchema, CommittedTransaction, CommandPreview } from "../commands/schema";
import { GravityModule } from "../../modules/gravity/GravityModule";
import { PotentialEnergyModule } from "../../modules/potential-energy/PotentialEnergyModule";
import { KineticEnergyLens } from "../../modules/kinetic-energy/KineticEnergyLens";
import { InclinedPlaneModule } from "../../modules/inclined-plane/InclinedPlaneModule";
import { FrictionPaintingModule } from "../../modules/friction-painting/FrictionPaintingModule";
import { VelocityVectorLens } from "../../modules/velocity-vector/VelocityVectorLens";
import { ChallengeLens } from "../../modules/challenge/ChallengeLens";
import { ModuleDefinition } from "../modules/schema";
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../logging/Logger';
import { CausalModelRuntime } from './CausalModelRuntime';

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

export type WorldRuntimeDiagnostics = Readonly<{
  notices: NormalizationNotice[];
  parity: DiagnosticResult;
}>;

export interface FramePhysicsSnapshot {
  timestamp: number;
  entities: Record<string, EntityPhysicsState>;
  observables: Record<string, unknown>;
}

export type TrajectoryPoint = [number, number, number];

export interface SelfHealingEvent {
  type: "rollback";
  entityId: string;
  corruptedProperty: "position" | "velocity" | "rotation" | "angularVelocity";
  corruptedValue: unknown;
  frameTimestamp: number;
  reason: string;
}

export function isFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

export function isValidVector3(vec: [number, number, number] | undefined | null): boolean {
  if (!vec || vec.length !== 3) return false;
  return isFiniteNumber(vec[0]) && isFiniteNumber(vec[1]) && isFiniteNumber(vec[2]);
}

export function isValidQuaternion(quat: [number, number, number, number] | undefined | null): boolean {
  if (!quat || quat.length !== 4) return false;
  const [x, y, z, w] = quat;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z) || !isFiniteNumber(w)) return false;
  const magSq = x * x + y * y + z * z + w * w;
  return Number.isFinite(magSq) && magSq > 1e-8;
}

export function validateEntityPhysicsState(state: EntityPhysicsState): {
  valid: boolean;
  reason?: string;
  corruptedProperty?: "position" | "velocity" | "rotation" | "angularVelocity";
  corruptedValue?: unknown;
} {
  if (!isValidVector3(state.position)) {
    return { valid: false, reason: `Invalid position: [${state.position?.join(', ')}]`, corruptedProperty: "position", corruptedValue: state.position };
  }
  if (!isValidQuaternion(state.rotation)) {
    return { valid: false, reason: `Invalid rotation quaternion: [${state.rotation?.join(', ')}]`, corruptedProperty: "rotation", corruptedValue: state.rotation };
  }
  if (!isValidVector3(state.linearVelocity)) {
    return { valid: false, reason: `Invalid linear velocity: [${state.linearVelocity?.join(', ')}]`, corruptedProperty: "velocity", corruptedValue: state.linearVelocity };
  }
  if (!isValidVector3(state.angularVelocity)) {
    return { valid: false, reason: `Invalid angular velocity: [${state.angularVelocity?.join(', ')}]`, corruptedProperty: "angularVelocity", corruptedValue: state.angularVelocity };
  }
  return { valid: true };
}

export class WorldRuntime {
  public document: CanonicalWorldDocument;
  public observables: ObservableGraph;
  public commands: CommandBus;
  public physics?: PhysicsAdapter;
  public readonly causalModels: CausalModelRuntime;
  public diagnostics?: WorldRuntimeDiagnostics;
  
  private lastTime: number = 0;
  private accumulator: number = 0;
  private readonly fixedTimeStep = 1 / 60;
  private _isRunning: boolean = false;
  private animationFrameId?: number;

  private lastValidSnapshot: FramePhysicsSnapshot | null = null;
  public consecutiveRollbacks: number = 0;
  public static readonly MAX_CONSECUTIVE_ROLLBACKS = 3;
  public isSafeguardTripped: boolean = false;
  public safeguardError?: string;
  private rollbackListeners: ((event: SelfHealingEvent) => void)[] = [];
  private trajectoryHistories = new Map<string, TrajectoryPoint[]>();
  private readonly initialDocument: CanonicalWorldDocument;

  // Input Tracking
  private activeKeys = new Set<string>();
  private pressedKeys = new Set<string>();

  public setKeyDown(key: string) {
    if (!this.activeKeys.has(key)) {
      this.pressedKeys.add(key);
    }
    this.activeKeys.add(key);
  }

  public setKeyUp(key: string) {
    this.activeKeys.delete(key);
    this.pressedKeys.delete(key);
  }

  public isKeyDown(key: string): boolean {
    return this.activeKeys.has(key) || this.activeKeys.has(key.toLowerCase()) || this.activeKeys.has(key.toUpperCase());
  }

  public wasKeyPressed(key: string): boolean {
    return this.pressedKeys.has(key) || this.pressedKeys.has(key.toLowerCase()) || this.pressedKeys.has(key.toUpperCase());
  }

  public on(event: "rollback", listener: (e: SelfHealingEvent) => void): () => void {
    if (event === "rollback") {
      this.rollbackListeners.push(listener);
      return () => {
        const idx = this.rollbackListeners.indexOf(listener);
        if (idx !== -1) this.rollbackListeners.splice(idx, 1);
      };
    }
    return () => {};
  }

  public constructor(initialDocument: CanonicalWorldDocument) {
    // We already passed a deeply-cloned canonical document from the pipeline
    this.document = initialDocument;
    // Runtime commands intentionally mutate `document`. Keep a separate durable
    // baseline so Reset can reconstruct the lab through the atomic load pipeline
    // instead of reconciling physics against an already-consumed interaction.
    this.initialDocument = structuredClone(initialDocument);
    this.observables = new ObservableGraph();
    this.commands = new CommandBus();
    this.causalModels = new CausalModelRuntime();
    this.causalModels.reconcile(this.document);
    
    this.commands.subscribe(this.handleTransaction.bind(this));
    
    this.initializeObservables();
    this.initializeModules();
  }

  public getInitialDocument(): CanonicalWorldDocument {
    return structuredClone(this.initialDocument);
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
    physics.setRuntime?.(runtime);
    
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
      for (const capability of entity.capabilities) {
        if (capability.type === 'simulation.causalModel' && !this.causalModels.hasProjection(entityId, capability.id)) {
          errors.push(`Projection Error: Authored causal model ${entityId}:${capability.id} has no deterministic runtime projection.`);
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  public setPhysicsAdapter(adapter: PhysicsAdapter) {
    this.physics = adapter;
    if (this.physics.setRuntime) {
      this.physics.setRuntime(this);
    }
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
    const schemaValidation = WorldCommandSchema.safeParse(command);
    if (!schemaValidation.success) {
      return {
        valid: false,
        willAdd: { observables: [], presentations: [], uiPanels: [] },
        conflicts: [`Command failed schema validation: ${schemaValidation.error.issues.map(i => i.message).join(', ')}`],
        warnings: []
      };
    }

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
    const schemaValidation = WorldCommandSchema.safeParse(command);
    if (!schemaValidation.success) {
      throw new Error(`Command failed schema validation: ${schemaValidation.error.issues.map(i => i.message).join(', ')}`);
    }

    logger.debug('command', 'command.dispatch', {
      commandType: command.type,
    });

    if (command.type === "entity.create") {
      const inverse: WorldCommand = {
        type: "entity.update",
        entityId: command.entity.id,
        patch: { _delete: true }
      };
      this.commands.commit(command, inverse);
    } else if (command.type === "module.install") {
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
    } else if (command.type === "entity.update") {
      const entity = Array.isArray(this.document.entities)
        ? (this.document.entities as any[]).find(e => e.id === command.entityId)
        : this.document.entities[command.entityId];
      if (entity) {
        const previousPatch: Record<string, unknown> = {};
        for (const key of Object.keys(command.patch)) {
          previousPatch[key] = structuredClone((entity as any)[key]);
        }
        const inverse: WorldCommand = {
          type: "entity.update",
          entityId: command.entityId,
          patch: previousPatch
        };
        this.commands.commit(command, inverse);
      } else {
        throw new Error(`Entity ${command.entityId} not found`);
      }
    } else if (command.type === "module.uninstall") {
      const installation = this.document.installedModules?.find(item => item.installationId === command.installationId);
      if (!installation) {
        throw new Error(`Module installation ${command.installationId} not found`);
      }
      this.commands.commit(command, {
        type: "module.restore",
        installation: structuredClone(installation)
      });
    } else if (command.type === "module.restore") {
      this.commands.commit(command, {
        type: "module.uninstall",
        installationId: command.installation.installationId
      });
    } else if (command.type === "parameter.set") {
      const previousValue = structuredClone(this.observables.get(command.observableId));
      this.commands.commit(command, {
        type: "parameter.set",
        observableId: command.observableId,
        value: previousValue
      });
    }
  }

  private handleTransaction(transaction: CommittedTransaction, isUndo: boolean) {
    const action = isUndo ? transaction.inverse : transaction.command;
    
    if (!('type' in action)) return;

    logger.debug('command', 'command.handleTransaction', {
      commandType: action.type,
      isUndo,
    });

    if (action.type === "entity.create") {
      const createCmd = action as any;
      logger.info('command', 'command.execute.entityCreate', {
        entityId: createCmd.entity.id,
        entityName: createCmd.entity.name,
      });
      if (Array.isArray(this.document.entities)) {
        (this.document.entities as any[]).push(structuredClone(createCmd.entity));
      } else {
        if (!this.document.entities) this.document.entities = {};
        this.document.entities[createCmd.entity.id] = structuredClone(createCmd.entity);
      }
      const pos = createCmd.entity.transform?.position || [0, 1, 0];
      this.ensureEntityObservables(createCmd.entity.id, pos);
      if (this.physics) {
        this.physics.reconcile(this.document);
      }
    } else if (action.type === "parameter.set") {
      const setCmd = action as any;
      logger.debug('command', 'command.execute.parameterSet', {
        observableId: setCmd.observableId,
      });
      this.observables.set(setCmd.observableId, setCmd.value, "user");
    } else if (action.type === "entity.update") {
      const updateCmd = action as any;
      if (updateCmd.patch && updateCmd.patch._delete) {
        logger.info('command', 'command.execute.entityDelete', {
          entityId: updateCmd.entityId,
        });
        if (Array.isArray(this.document.entities)) {
          const idx = (this.document.entities as any[]).findIndex((e: any) => e.id === updateCmd.entityId);
          if (idx !== -1) (this.document.entities as any[]).splice(idx, 1);
        } else if (this.document.entities && this.document.entities[updateCmd.entityId]) {
          delete this.document.entities[updateCmd.entityId];
        }
        if (this.physics) {
          this.physics.reconcile(this.document);
        }
      } else {
        const entity = Array.isArray(this.document.entities)
          ? (this.document.entities as any[]).find(e => e.id === updateCmd.entityId)
          : (this.document.entities[updateCmd.entityId] as EntityDefinition | undefined);
        if (entity && updateCmd.patch) {
          logger.debug('command', 'command.execute.entityUpdate', {
            entityId: updateCmd.entityId,
            patchKeys: Object.keys(updateCmd.patch),
          });
          Object.assign(entity, structuredClone(updateCmd.patch));
          if (this.physics) {
            this.physics.reconcile(this.document);
          }
        }
      }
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
      if (this.physics) {
        this.physics.reconcile(this.document);
      }
    } else if (action.type === "module.uninstall") {
      if (this.document.installedModules) {
        const idx = this.document.installedModules.findIndex(m => m.installationId === action.installationId);
        if (idx !== -1) {
          const installation = this.document.installedModules[idx];
          this.uninstallModuleLogic(installation);
          this.document.installedModules.splice(idx, 1);
        }
      }
      if (this.physics) {
        this.physics.reconcile(this.document);
      }
    } else if (action.type === "module.restore") {
      const installation = structuredClone((action as any).installation) as any;
      this.document.installedModules = this.document.installedModules || [];
      const alreadyInstalled = this.document.installedModules.some(item => item.installationId === installation.installationId);
      if (!alreadyInstalled) {
        this.document.installedModules.push(installation);
        this.installModuleLogic(installation);
      }
      if (this.physics) {
        this.physics.reconcile(this.document);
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
    this.causalModels.reconcile(this.document);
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
                    try { return ctx.get(resolvedKey); } catch {}
                  }

                  // 2. Direct lookup in graph
                  try {
                    return ctx.get(resolvedKey);
                  } catch {}

                  // 3. Fallback: match by suffix against resolved dependencies
                  const matchedDep = resolvedDeps?.find(d => d === resolvedKey || d.endsWith(`.${resolvedKey}`));
                  if (matchedDep) {
                    try { return ctx.get(matchedDep); } catch {}
                  }

                  return undefined;
                }
              };
              return derived.derive ? derived.derive(mappedCtx as any) : undefined;
            }
          });
          
          if (!installation.owns.observables.includes(resolvedId)) {
            installation.owns.observables.push(resolvedId);
          }
        } catch (e) {
          logger.warn('module', 'module.error', {
            moduleId: installation.moduleId,
            errorType: 'observableRegistration',
            errorMessage: (e as Error)?.message || String(e),
            observableId: resolvedId,
          });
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
    if (this.animationFrameId !== undefined && typeof cancelAnimationFrame !== 'undefined') {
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

    if (typeof requestAnimationFrame !== 'undefined') {
      this.animationFrameId = requestAnimationFrame(this.loop);
    }
  };

  private emitRollbackEvent(event: SelfHealingEvent) {
    for (const listener of this.rollbackListeners) {
      try {
        listener(event);
      } catch {}
    }
  }

  private getEntitiesList(): EntityDefinition[] {
    if (!this.document.entities) return [];
    if (Array.isArray(this.document.entities)) {
      return this.document.entities as EntityDefinition[];
    }
    return Object.values(this.document.entities) as EntityDefinition[];
  }

  public capturePhysicsSnapshot(): FramePhysicsSnapshot {
    const entityStates: Record<string, EntityPhysicsState> = {};
    const entities = this.getEntitiesList();

    for (const entity of entities) {
      const hasPhysics = entity.capabilities?.some((c: any) => c.type === "physics.rigidBody");
      if (hasPhysics && this.physics) {
        const state = this.physics.getPhysicsState(entity.id);
        if (state) {
          entityStates[entity.id] = {
            position: [...state.position],
            rotation: [...state.rotation],
            linearVelocity: [...state.linearVelocity],
            angularVelocity: [...state.angularVelocity]
          };
        }
      }
    }

    const obsValues: Record<string, unknown> = {};
    if (this.observables && typeof this.observables.getAllStates === 'function') {
      for (const [id, state] of this.observables.getAllStates().entries()) {
        obsValues[id] = state.value;
      }
    }

    return {
      timestamp: typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(),
      entities: entityStates,
      observables: obsValues
    };
  }

  public validateCurrentPhysicsState(): { 
    valid: boolean; 
    corruptedEntityId?: string; 
    reason?: string; 
    corruptedProperty?: "position" | "velocity" | "rotation" | "angularVelocity"; 
    corruptedValue?: unknown 
  } {
    if (!this.physics) return { valid: true };

    const entities = this.getEntitiesList();

    for (const entity of entities) {
      const hasPhysics = entity.capabilities?.some((c: any) => c.type === "physics.rigidBody");
      if (hasPhysics) {
        const state = this.physics.getPhysicsState(entity.id);
        if (!state) {
          return { 
            valid: false, 
            corruptedEntityId: entity.id, 
            reason: "Missing physics state", 
            corruptedProperty: "position", 
            corruptedValue: null 
          };
        }
        const val = validateEntityPhysicsState(state);
        if (!val.valid) {
          return {
            valid: false,
            corruptedEntityId: entity.id,
            reason: val.reason,
            corruptedProperty: val.corruptedProperty,
            corruptedValue: val.corruptedValue
          };
        }
      }
    }
    return { valid: true };
  }

  /**
   * Advances an uncommitted candidate without self-healing side effects so
   * numerical corruption is a load-time validation failure, not a browser-time
   * emergency. Candidate runtimes are discarded after this probe.
   */
  public probeNumericalStability(stepCount = 300, deltaSeconds = 1 / 60): DiagnosticResult {
    if (!Number.isInteger(stepCount) || stepCount < 1) {
      return { valid: false, errors: ['Numerical stability probe requires a positive integer step count'] };
    }
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
      return { valid: false, errors: ['Numerical stability probe requires a positive finite timestep'] };
    }

    for (let stepIndex = 0; stepIndex < stepCount; stepIndex++) {
      this.physics?.step(deltaSeconds);
      this.causalModels.step(deltaSeconds);

      const physicsValidation = this.validateCurrentPhysicsState();
      if (!physicsValidation.valid) {
        return {
          valid: false,
          errors: [
            `Numerical stability probe failed at step ${stepIndex + 1} for entity '${physicsValidation.corruptedEntityId ?? 'unknown'}': ${physicsValidation.reason ?? 'invalid physics state'}`
          ]
        };
      }

      this.syncPhysicsToObservables();
      for (const entity of this.getEntitiesList()) {
        for (const capability of entity.capabilities) {
          if (capability.type !== 'simulation.causalModel') continue;
          const values = this.causalModels.getValues(entity.id, capability.id);
          for (const state of capability.states) {
            if (!Number.isFinite(values[state.id])) {
              return {
                valid: false,
                errors: [
                  `Numerical stability probe failed at step ${stepIndex + 1} for causal state '${entity.id}:${capability.id}:${state.id}'`
                ]
              };
            }
          }
        }
      }
    }

    return { valid: true, errors: [] };
  }

  public rollbackToSnapshot(snapshot: FramePhysicsSnapshot) {
    if (!this.physics) return;

    for (const [entityId, state] of Object.entries(snapshot.entities)) {
      this.physics.setPhysicsState(entityId, state);
      this.physics.resetForces(entityId);
    }
    if (snapshot.observables) {
      for (const [obsId, val] of Object.entries(snapshot.observables)) {
        try {
          this.observables.set(obsId, val, "physics");
        } catch {}
      }
    }
    this.syncPhysicsToObservables();
  }

  private tripSafeguard(entityId: string, reason: string) {
    this.isSafeguardTripped = true;
    this.stop();
    this.safeguardError = `Self-Healing Engine: Physics suspended after ${WorldRuntime.MAX_CONSECUTIVE_ROLLBACKS} consecutive rollbacks due to instability in entity '${entityId}' (${reason}).`;

    if (this.lastValidSnapshot && this.physics) {
      for (const [eId, state] of Object.entries(this.lastValidSnapshot.entities)) {
        this.physics.setPhysicsState(eId, {
          ...state,
          linearVelocity: [0, 0, 0],
          angularVelocity: [0, 0, 0]
        });
        this.physics.resetForces(eId);
      }
    }
    this.syncPhysicsToObservables();
    logger.error('world', 'world.selfHealing.tripped', {
      entityId: entityId,
      corruptedProperty: reason,
      reason: this.safeguardError || reason,
      consecutiveRollbacks: this.consecutiveRollbacks,
    });
  }

  public getConsecutiveRollbacks(): number {
    return this.consecutiveRollbacks;
  }

  public ensureEntityObservables(entityId: string, initialPos: [number, number, number]) {
    try {
      this.observables.get(`${entityId}.position`);
    } catch {
      this.observables.register(
        { id: `${entityId}.position`, valueType: "vector3", dimension: "length", authority: "physics" },
        initialPos
      );
    }
    try {
      this.observables.get(`${entityId}.velocity`);
    } catch {
      this.observables.register(
        { id: `${entityId}.velocity`, valueType: "vector3", dimension: "velocity", authority: "physics" },
        [0, 0, 0]
      );
    }
  }

  public syncPhysicsToObservables() {
    if (!this.physics) return;

    const entities = this.getEntitiesList();

    for (const entity of entities) {
      const hasPhysics = entity.capabilities?.some((c: any) => c.type === "physics.rigidBody");
      if (hasPhysics) {
        const state = this.physics.getPhysicsState(entity.id);
        if (state) {
          this.ensureEntityObservables(entity.id, state.position);
          try {
            this.observables.set(`${entity.id}.position`, state.position, "physics");
          } catch {}
          try {
            this.observables.set(`${entity.id}.velocity`, state.linearVelocity, "physics");
          } catch {}
        }
      }
    }
  }

  private trajectoryKey(entityId: string, capabilityId: string): string {
    return `${entityId}:${capabilityId}`;
  }

  private sampleTrajectoryHistories(): void {
    if (!this.physics) return;

    const activeKeys = new Set<string>();
    for (const entity of this.getEntitiesList()) {
      for (const capability of entity.capabilities) {
        if (capability.type !== 'visual.trajectoryTrail') continue;

        const key = this.trajectoryKey(entity.id, capability.id);
        activeKeys.add(key);
        const sourceEntityId = capability.sourceObservable?.endsWith('.position')
          ? capability.sourceObservable.slice(0, -'.position'.length)
          : entity.id;
        const transform = this.physics.getTransform(sourceEntityId);
        if (!transform) continue;

        const points = this.trajectoryHistories.get(key) || [];
        const next: TrajectoryPoint = [...transform.position];
        const last = points[points.length - 1];
        const moved = !last || Math.hypot(next[0] - last[0], next[1] - last[1], next[2] - last[2]) > 0.0005;
        if (moved) points.push(next);

        const maxSamples = Math.max(2, Math.ceil((capability.historySeconds ?? 8) * 60));
        if (points.length > maxSamples) points.splice(0, points.length - maxSamples);
        this.trajectoryHistories.set(key, points);
      }
    }

    for (const key of this.trajectoryHistories.keys()) {
      if (!activeKeys.has(key)) this.trajectoryHistories.delete(key);
    }
  }

  public getTrajectoryHistory(entityId: string, capabilityId: string): readonly TrajectoryPoint[] {
    return this.trajectoryHistories.get(this.trajectoryKey(entityId, capabilityId)) || [];
  }

  public resetVisualizationHistory(): void {
    this.trajectoryHistories.clear();
    this.causalModels.reset();
  }

  public step(deltaSeconds: number) {
    if (this.isSafeguardTripped || !this.physics) return;

    // 1. Capture snapshot prior to step if none exists
    if (!this.lastValidSnapshot) {
      this.lastValidSnapshot = this.capturePhysicsSnapshot();
    }

    // 2. Step physics simulation
    this.physics.step(deltaSeconds);
    this.causalModels.step(deltaSeconds);

    // 3. Post-step validation across ALL entities with physics capability
    const validation = this.validateCurrentPhysicsState();

    if (validation.valid) {
      // Success! Reset consecutive rollback counter
      this.consecutiveRollbacks = 0;
      // Update last known valid snapshot
      this.lastValidSnapshot = this.capturePhysicsSnapshot();
      // Sync observables for all entities
      this.syncPhysicsToObservables();
      this.sampleTrajectoryHistories();
    } else {
      // Corruption detected!
      this.consecutiveRollbacks++;
      const corruptedEntityId = validation.corruptedEntityId || "unknown";
      const corruptedProperty = validation.corruptedProperty || "position";
      const reason = validation.reason || "Invalid number in physics state";

      const event: SelfHealingEvent = {
        type: "rollback",
        entityId: corruptedEntityId,
        corruptedProperty,
        corruptedValue: validation.corruptedValue,
        frameTimestamp: typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(),
        reason
      };

      logger.warn('world', 'world.selfHealing.rollback', {
        entityId: corruptedEntityId,
        corruptedProperty: corruptedProperty,
        reason,
        consecutiveRollbacks: this.consecutiveRollbacks,
      });

      this.emitRollbackEvent(event);

      if (this.consecutiveRollbacks >= WorldRuntime.MAX_CONSECUTIVE_ROLLBACKS) {
        this.tripSafeguard(corruptedEntityId, reason);
      } else if (this.lastValidSnapshot) {
        this.rollbackToSnapshot(this.lastValidSnapshot);
      }
    }

    // 4. Clear momentary pressed keys after the frame has processed them
    this.pressedKeys.clear();
  }

  public forceSelfHealingTrip(entityId: string, reason: string) {
    this.tripSafeguard(entityId, reason);
  }
}

// Atomic Loader Function
export async function replaceWorld(raw: unknown): Promise<WorldLoadResult> {
  const startTime = performance.now();
  logger.info('world', 'world.load.start', {
    schemaVersion: (raw as any)?.schemaVersion,
    entityCount: Object.keys((raw as any)?.entities || {}).length,
  });

  try {
    const migrated = migrateWorldDocument(raw);
    const validated = validateWorldDocument(migrated);
    validateSemanticCompatibility(validated);
    
    const normalized = normalizeWorldDocument(validated);
    const candidate = await WorldRuntime.create(normalized.document);
    
    const diagnostics = candidate.validateProjectionParity();
    
    // Store diagnostics on runtime for UI
    candidate.diagnostics = {
      notices: normalized.notices,
      parity: diagnostics
    };

    // Expose for playwright
    (window as Window & { __worldDiagnostics?: WorldRuntimeDiagnostics }).__worldDiagnostics = candidate.diagnostics;

    if (!diagnostics.valid) {
      candidate.stop();
      if (candidate.physics) candidate.physics.dispose();
      const durationMs = performance.now() - startTime;
      logger.error('world', 'world.load.fail', {
        failedStage: 'parity',
        errors: diagnostics.errors,
        durationMs,
      });
      return { success: false, errors: diagnostics.errors };
    }
    
    const durationMs = performance.now() - startTime;
    const doc = normalized.document;
    logger.info('world', 'world.load.success', {
      worldId: doc.id,
      worldName: doc.name,
      entityCount: Object.keys(doc.entities || {}).length,
      loadDurationMs: Math.round(durationMs),
      normalizationNoticeCount: normalized.notices?.length || 0,
    });
    return { success: true, runtime: candidate };
  } catch (err: any) {
    const durationMs = performance.now() - startTime;
    const stage = err.message?.includes('migration') ? 'migrate'
      : err.message?.includes('validation') || err.message?.includes('Zod') ? 'validate'
      : err.message?.includes('semantic') ? 'semantic'
      : 'create';
    logger.error('world', 'world.load.fail', {
      failedStage: stage,
      errors: [err.message],
      durationMs: Math.round(durationMs),
    });
    return { success: false, errors: [err.message] };
  }
}
