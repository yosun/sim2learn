import { EntityDefinition, readArticulatedAssemblyMetadata } from '../core/document/schema';
import { WorldRuntime } from '../core/runtime/WorldRuntime';

export interface SceneGroup {
  id: string;
  label: string;
  entities: EntityDefinition[];
}

export function isDynamicEntity(entity: EntityDefinition): boolean {
  const rigidBody = entity.capabilities.find(capability => capability.type === 'physics.rigidBody');
  return rigidBody?.type === 'physics.rigidBody' && !rigidBody.isStatic;
}

function isEnvironment(entity: EntityDefinition): boolean {
  const searchable = `${entity.id} ${entity.name}`.toLowerCase();
  return searchable.includes('ground') || searchable.includes('floor') || searchable.includes('environment');
}

export function buildSceneGroups(runtime: WorldRuntime): SceneGroup[] {
  const entities = Object.values(runtime.document.entities);
  const assigned = new Set<string>();
  const groups: SceneGroup[] = [];

  for (const assembly of readArticulatedAssemblyMetadata(runtime.document.metadata?.articulatedAssemblies)) {
    const memberIds = [assembly.anchorEntityId, ...assembly.linkEntityIds, ...assembly.nodeEntityIds];
    const members = memberIds
      .map(entityId => runtime.document.entities[entityId])
      .filter((entity): entity is EntityDefinition => Boolean(entity));
    if (members.length > 0) {
      members.forEach(entity => assigned.add(entity.id));
      groups.push({ id: assembly.id, label: assembly.name, entities: members });
    }
  }

  const remaining = entities.filter(entity => !assigned.has(entity.id));
  const lessonObjects = remaining.filter(entity => !isEnvironment(entity) && (
    Boolean(entity.affordances?.length) || isDynamicEntity(entity)
  ));
  const environment = remaining.filter(isEnvironment);
  const structure = remaining.filter(entity => !lessonObjects.includes(entity) && !environment.includes(entity));

  if (lessonObjects.length) groups.push({ id: 'lesson-objects', label: 'Lesson objects', entities: lessonObjects });
  if (structure.length) groups.push({ id: 'structure', label: 'Structure', entities: structure });
  if (environment.length) groups.push({ id: 'environment', label: 'Environment', entities: environment });
  return groups;
}
