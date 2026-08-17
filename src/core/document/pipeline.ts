import {
  RawWorldDocument,
  ValidatedWorldDocument,
  CanonicalWorldDocument,
  EntityDefinition,
  WorldDocumentAuthoringSchema,
  CanonicalWorldDocumentSchema,
  EntityDefinitionSchema,
  RegimeConfigSchema
} from "./schema";

export interface NormalizationNotice {
  path: string;
  operation: string;
  source: unknown;
  result: unknown;
}

export interface NormalizationResult {
  document: CanonicalWorldDocument;
  notices: NormalizationNotice[];
}

export function migrateWorldDocument(raw: RawWorldDocument): unknown {
  if (typeof raw === 'object' && raw !== null) {
    const clone = JSON.parse(JSON.stringify(raw));
    // Migrate legacy chemistry.molecular to chemistry.molecular_dynamics
    if (clone.regime === "chemistry.molecular") {
      clone.regime = "chemistry.molecular_dynamics";
    }
    if (clone.regimeConfig && clone.regimeConfig.type === "chemistry.molecular") {
      clone.regimeConfig.type = "chemistry.molecular_dynamics";
    }
    // Normalize entity capabilities shape types if needed
    if (clone.entities && typeof clone.entities === 'object') {
      for (const entity of Object.values(clone.entities) as any[]) {
        if (entity && Array.isArray(entity.capabilities)) {
          for (const cap of entity.capabilities) {
            if (cap && cap.type === 'visual.mesh' && cap.shape && typeof cap.shape === 'object') {
              const st = String(cap.shape.type || '').toLowerCase();
              if (['sphere', 'circle', 'dot', 'particle', 'ball'].includes(st)) {
                cap.shape.type = 'sphere';
              } else if (['cylinder', 'rod', 'stick', 'capsule', 'cone'].includes(st)) {
                cap.shape.type = 'cylinder';
              } else if (!['box', 'sphere', 'cylinder'].includes(cap.shape.type)) {
                cap.shape.type = 'box';
              }
            }
            if (cap && cap.type === 'physics.collider' && cap.shape && typeof cap.shape === 'object') {
              const st = String(cap.shape.type || '').toLowerCase();
              if (!['box', 'sphere', 'cylinder', 'capsule', 'cone', 'plane', 'compound'].includes(st)) {
                cap.shape.type = 'box';
              }
            }
          }
        }
      }
    }
    return clone;
  }
  return raw;
}

export function validateWorldDocument(migrated: unknown): ValidatedWorldDocument {
  // Zod structural validation
  return WorldDocumentAuthoringSchema.parse(migrated);
}

export function validateSemanticCompatibility(doc: ValidatedWorldDocument): void {
  // Check that all bindings in modules point to valid entities
  if (doc.installedModules) {
    for (const mod of doc.installedModules) {
      for (const [key, entityId] of Object.entries(mod.bindings)) {
        if (!doc.entities[entityId]) {
          throw new Error(`Semantic Error: Module ${mod.moduleId} binds '${key}' to unknown entity '${entityId}'`);
        }
      }
    }
  }

  // Cross-reference checks for capabilities
  for (const entity of Object.values(doc.entities)) {
    for (const affordance of entity.affordances || []) {
      if (!doc.entities[affordance.targetEntityId]) {
        throw new Error(`Semantic Error: Entity '${entity.id}' affordance '${affordance.id}' targets unknown entity '${affordance.targetEntityId}'`);
      }
      if (affordance.type === 'projection-gesture' && !doc.entities[affordance.anchorEntityId]) {
        throw new Error(`Semantic Error: Entity '${entity.id}' affordance '${affordance.id}' anchors to unknown entity '${affordance.anchorEntityId}'`);
      }
      if (affordance.type === 'adjust-angle' && !doc.observables?.some(observable => observable.id === affordance.observableId)) {
        throw new Error(`Semantic Error: Entity '${entity.id}' affordance '${affordance.id}' references unknown observable '${affordance.observableId}'`);
      }
    }

    const colliders = entity.capabilities.filter(c => c.type === "physics.collider");
    const rigidBodies = entity.capabilities.filter(c => c.type === "physics.rigidBody");
    
    // A dynamic rigid body must have mass
    for (const rb of rigidBodies) {
      if (rb.type === "physics.rigidBody" && !rb.isStatic && (rb.massKg === undefined || rb.massKg <= 0)) {
        throw new Error(`Semantic Error: Entity '${entity.id}' has a dynamic rigidBody but no valid massKg`);
      }
    }

    // A collider without a rigid body is invalid
    if (colliders.length > 0 && rigidBodies.length === 0) {
      throw new Error(`Semantic Error: Entity '${entity.id}' has a collider but no rigidBody capability`);
    }

    // Check spring target entity references
    const springs = entity.capabilities.filter(c => c.type === "physics.spring");
    for (const sp of springs) {
      if (sp.type === "physics.spring" && sp.targetEntityId) {
        if (!doc.entities[sp.targetEntityId]) {
          throw new Error(`Semantic Error: Entity '${entity.id}' spring capability targets non-existent entity '${sp.targetEntityId}'`);
        }
      }
    }

    // Check molecular bond target entity references
    const bonds = entity.capabilities.filter(c => c.type === "chemistry.molecularBond");
    for (const bond of bonds) {
      if (bond.type === "chemistry.molecularBond" && bond.targetEntityId) {
        if (!doc.entities[bond.targetEntityId]) {
          throw new Error(`Semantic Error: Entity '${entity.id}' molecularBond capability targets non-existent entity '${bond.targetEntityId}'`);
        }
      }
    }

    // Check physics.joint target entity references
    const joints = entity.capabilities.filter(c => c.type === "physics.joint");
    for (const j of joints) {
      if (j.type === "physics.joint" && j.targetEntityId) {
        if (!doc.entities[j.targetEntityId]) {
          throw new Error(`Semantic Error: Entity '${entity.id}' joint capability targets non-existent entity '${j.targetEntityId}'`);
        }
      }
    }

    // Check for duplicate capability IDs
    const capIds = new Set<string>();
    for (const cap of entity.capabilities) {
      if (capIds.has(cap.id)) {
        throw new Error(`Semantic Error: Entity '${entity.id}' has duplicate capability ID '${cap.id}'`);
      }
      capIds.add(cap.id);
    }

    const causalModels = entity.capabilities.filter(capability => capability.type === 'simulation.causalModel');
    for (const model of causalModels) {
      const parameterIds = new Set(model.parameters.map(parameter => parameter.id));
      const stateIds = new Set(model.states.map(state => state.id));
      if (parameterIds.size !== model.parameters.length || stateIds.size !== model.states.length) {
        throw new Error(`Semantic Error: Entity '${entity.id}' causal model '${model.id}' has duplicate parameter or state IDs`);
      }
      const readableIds = new Set([...parameterIds, ...stateIds]);
      for (const relationship of model.relationships) {
        if (!stateIds.has(relationship.outputStateId)) {
          throw new Error(`Semantic Error: Causal relationship '${relationship.id}' writes unknown state '${relationship.outputStateId}'`);
        }
        const inputIds = relationship.type === 'linear' || relationship.type === 'inverse-square' || relationship.type === 'first-order-response'
          ? [relationship.inputId]
          : relationship.type === 'selection'
            ? [relationship.environmentInputId]
            : relationship.type === 'harmonic-sum'
              ? [relationship.frequencyInputId]
              : relationship.environmentInputId
                ? [relationship.environmentInputId]
                : [];
        for (const inputId of inputIds) {
          if (!readableIds.has(inputId)) {
            throw new Error(`Semantic Error: Causal relationship '${relationship.id}' reads unknown value '${inputId}'`);
          }
        }
      }
    }

    const graphCapabilities = entity.capabilities.filter(capability => capability.type === 'visual.graph');
    for (const graph of graphCapabilities) {
      const stateIds = new Set(causalModels.flatMap(model => model.states.map(state => state.id)));
      for (const series of graph.series) {
        if (!stateIds.has(series.stateId)) {
          throw new Error(`Semantic Error: Graph '${graph.id}' references unknown causal state '${series.stateId}'`);
        }
      }
    }

    const audioCapabilities = entity.capabilities.filter(capability => capability.type === 'audio.oscillatorBank');
    for (const audio of audioCapabilities) {
      const parameterIds = new Set(causalModels.flatMap(model => model.parameters.map(parameter => parameter.id)));
      if (!parameterIds.has(audio.frequencyParameterId)) {
        throw new Error(`Semantic Error: Audio bank '${audio.id}' references unknown frequency parameter '${audio.frequencyParameterId}'`);
      }
    }
  }
}

export function normalizeWorldDocument(validated: ValidatedWorldDocument): NormalizationResult {
  const notices: NormalizationNotice[] = [];
  
  // Create a deep copy to mutate for canonical form
  const canonical = JSON.parse(JSON.stringify(validated)) as any;

  // 1. Normalize Regime Configuration
  if (canonical.regimeConfig) {
    // Already structured, parse/fill defaults via Zod
    const parsedConfig = RegimeConfigSchema.parse(canonical.regimeConfig);
    canonical.regimeConfig = parsedConfig;
    canonical.regime = parsedConfig.type;
  } else if (canonical.regime) {
    const regimeType = canonical.regime === "chemistry.molecular" ? "chemistry.molecular_dynamics" : canonical.regime;
    const parsedConfig = RegimeConfigSchema.parse({ type: regimeType });
    if (canonical.regime === "chemistry.molecular" || canonical.regime !== "macroscopic.mechanics") {
      notices.push({
        path: "regimeConfig",
        operation: "expand-regime-string",
        source: canonical.regime,
        result: parsedConfig
      });
    }
    canonical.regimeConfig = parsedConfig;
    canonical.regime = parsedConfig.type;
  } else {
    const parsedConfig = RegimeConfigSchema.parse({ type: "macroscopic.mechanics" });
    canonical.regimeConfig = parsedConfig;
    canonical.regime = "macroscopic.mechanics";
  }

  // 2. Normalization logic (e.g., euler to quaternion)
  for (const [entityId, val] of Object.entries(canonical.entities)) {
    const entity = val as EntityDefinition;
    // Normalize root transform
    if (entity.transform?.rotation?.type === "euler") {
      const euler = entity.transform.rotation;
      const q = eulerToQuaternionXYZ(euler.value[0], euler.value[1], euler.value[2]);
      
      notices.push({
        path: `entities.${entityId}.transform.rotation`,
        operation: "euler-to-quaternion",
        source: euler,
        result: { type: "quaternion", value: q }
      });
      
      entity.transform.rotation = { type: "quaternion", value: q };
    }

    // Normalize capability local transforms
    if (entity.capabilities) {
      for (const cap of entity.capabilities) {
        if (
          (cap.type === "visual.mesh" ||
           cap.type === "physics.collider" ||
           cap.type === "physics.rigidBody" ||
           cap.type === "physics.thruster" ||
           cap.type === "physics.spring") &&
          cap.localTransform?.rotation?.type === "euler"
        ) {
          const euler = cap.localTransform.rotation;
          const q = eulerToQuaternionXYZ(euler.value[0], euler.value[1], euler.value[2]);
          
          notices.push({
            path: `entities.${entityId}.capabilities.${cap.id}.localTransform.rotation`,
            operation: "euler-to-quaternion",
            source: euler,
            result: { type: "quaternion", value: q }
          });
          
          cap.localTransform.rotation = { type: "quaternion", value: q };
        }
      }
    }
  }

  // Ensure deterministic key ordering
  const deterministicCanonical = sortObjectKeys(canonical) as CanonicalWorldDocument;
  
  // Final validation of canonical format
  CanonicalWorldDocumentSchema.parse(deterministicCanonical);

  return {
    document: deterministicCanonical,
    notices
  };
}

export interface AtomicUpdateResult {
  success: boolean;
  errors?: string[];
  normalizedPatch?: Record<string, unknown>;
}

export function validateAndExecuteEntityUpdate(
  runtime: { document: any; dispatchCommand: (cmd: any) => void },
  entityId: string,
  proposedPatch: Record<string, unknown>
): AtomicUpdateResult {
  try {
    // 1. Deep clone current document
    const candidateDoc: ValidatedWorldDocument = structuredClone(runtime.document);
    const candidateEntity = candidateDoc.entities[entityId];

    if (!candidateEntity) {
      return { success: false, errors: [`Entity ${entityId} not found`] };
    }

    // 2. Apply proposed patch
    Object.assign(candidateEntity, proposedPatch);

    // 3. Structural Zod Validation
    const zodResult = EntityDefinitionSchema.safeParse(candidateEntity);
    if (!zodResult.success) {
      const errors = zodResult.error.issues.map(i => `${i.path.join('.') || 'entity'}: ${i.message}`);
      return { success: false, errors };
    }

    const docResult = WorldDocumentAuthoringSchema.safeParse(candidateDoc);
    if (!docResult.success) {
      const errors = docResult.error.issues.map(i => `${i.path.join('.')}: ${i.message}`);
      return { success: false, errors };
    }

    // 4. Semantic Validation
    validateSemanticCompatibility(candidateDoc);

    // 5. Normalization (Quaternion conversion & deterministic shape)
    const normalized = normalizeWorldDocument(candidateDoc);

    // Extract the normalized entity patch
    const normalizedEntity = normalized.document.entities[entityId];

    // 6. Atomic Dispatch
    runtime.dispatchCommand({
      type: 'entity.update',
      entityId,
      patch: structuredClone(normalizedEntity)
    });

    return { success: true, normalizedPatch: normalizedEntity };
  } catch (err: any) {
    return { success: false, errors: [err.message || String(err)] };
  }
}

export function eulerToQuaternionXYZ(x: number, y: number, z: number): [number, number, number, number] {
  const cx = Math.cos(x * 0.5);
  const cy = Math.cos(y * 0.5);
  const cz = Math.cos(z * 0.5);
  const sx = Math.sin(x * 0.5);
  const sy = Math.sin(y * 0.5);
  const sz = Math.sin(z * 0.5);
  
  // Normalization to ensure magnitude = 1
  const qx = sx * cy * cz + cx * sy * sz;
  const qy = cx * sy * cz - sx * cy * sz;
  const qz = cx * cy * sz + sx * sy * cz;
  const qw = cx * cy * cz - sx * sy * sz;
  
  const mag = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
  if (mag > 0) {
    return [qx / mag, qy / mag, qz / mag, qw / mag];
  }
  return [0, 0, 0, 1];
}

function sortObjectKeys(obj: any): any {
  if (typeof obj !== 'object' || obj === null) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys);
  }
  const sortedKeys = Object.keys(obj).sort();
  const result: any = {};
  for (const key of sortedKeys) {
    result[key] = sortObjectKeys(obj[key]);
  }
  return result;
}
