import {
  RawWorldDocument,
  ValidatedWorldDocument,
  CanonicalWorldDocument,
  EntityDefinition,
  WorldDocumentAuthoringSchema,
  CanonicalWorldDocumentSchema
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
  // In the future, this will handle upgrading schema versions (e.g. 0.1 to 0.2)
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
    const colliders = entity.capabilities.filter(c => c.type === "physics.collider");
    const rigidBodies = entity.capabilities.filter(c => c.type === "physics.rigidBody");
    
    // A dynamic rigid body must have mass
    for (const rb of rigidBodies) {
      if (rb.type === "physics.rigidBody" && !rb.isStatic && (rb.massKg === undefined || rb.massKg <= 0)) {
        throw new Error(`Semantic Error: Entity '${entity.id}' has a dynamic rigidBody but no valid massKg`);
      }
    }

    // A collider without a rigid body is not technically invalid in Rapier (it would just be static fixed geometry),
    // but in our world we require all physics objects to have a rigid body definition to specify isStatic explicitly.
    if (colliders.length > 0 && rigidBodies.length === 0) {
      throw new Error(`Semantic Error: Entity '${entity.id}' has a collider but no rigidBody capability`);
    }

    // Check for duplicate capability IDs
    const capIds = new Set<string>();
    for (const cap of entity.capabilities) {
      if (capIds.has(cap.id)) {
        throw new Error(`Semantic Error: Entity '${entity.id}' has duplicate capability ID '${cap.id}'`);
      }
      capIds.add(cap.id);
    }
  }
}

export function normalizeWorldDocument(validated: ValidatedWorldDocument): NormalizationResult {
  const notices: NormalizationNotice[] = [];
  
  // Create a deep copy to mutate for canonical form
  const canonical = JSON.parse(JSON.stringify(validated)) as CanonicalWorldDocument;

  // Normalization logic (e.g., euler to quaternion)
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
        if ((cap.type === "visual.mesh" || cap.type === "physics.collider" || cap.type === "physics.rigidBody") && cap.localTransform?.rotation?.type === "euler") {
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

function eulerToQuaternionXYZ(x: number, y: number, z: number): [number, number, number, number] {
  const cx = Math.cos(x * 0.5);
  const cy = Math.cos(y * 0.5);
  const cz = Math.cos(z * 0.5);
  const sx = Math.sin(x * 0.5);
  const sy = Math.sin(y * 0.5);
  const sz = Math.sin(z * 0.5);
  
  // Normalization to ensure magnitude = 1 (helps avoid precision issues)
  const qx = sx * cy * cz + cx * sy * sz;
  const qy = cx * sy * cz - sx * cy * sz;
  const qz = cx * cy * sz + sx * sy * cz;
  const qw = cx * cy * cz - sx * sy * sz;
  
  const mag = Math.sqrt(qx*qx + qy*qy + qz*qz + qw*qw);
  if (mag > 0) {
    return [qx/mag, qy/mag, qz/mag, qw/mag];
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
