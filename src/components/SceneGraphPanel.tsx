import { useMemo, useState } from 'react';
import { Box, ChevronDown, CircleDot, Focus, Lock, Search, X } from 'lucide-react';
import { EntityDefinition, readArticulatedAssemblyMetadata } from '../core/document/schema';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';

interface SceneGraphPanelProps {
  runtime: WorldRuntime;
  onClose: () => void;
}

interface SceneGroup {
  id: string;
  label: string;
  entities: EntityDefinition[];
}

function isDynamic(entity: EntityDefinition): boolean {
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
    Boolean(entity.affordances?.length) || isDynamic(entity)
  ));
  const environment = remaining.filter(isEnvironment);
  const structure = remaining.filter(entity => !lessonObjects.includes(entity) && !environment.includes(entity));

  if (lessonObjects.length) groups.push({ id: 'lesson-objects', label: 'Lesson objects', entities: lessonObjects });
  if (structure.length) groups.push({ id: 'structure', label: 'Structure', entities: structure });
  if (environment.length) groups.push({ id: 'environment', label: 'Environment', entities: environment });
  return groups;
}

export function SceneGraphPanel({ runtime, onClose }: SceneGraphPanelProps) {
  const [query, setQuery] = useState('');
  const selectedEntityId = useAppStore(state => state.selectedEntityId);
  const setSelectedEntityId = useAppStore(state => state.setSelectedEntityId);
  const requestCameraFocus = useAppStore(state => state.requestCameraFocus);
  const groups = useMemo(() => buildSceneGroups(runtime), [runtime, runtime.document]);
  const normalizedQuery = query.trim().toLowerCase();
  const visibleGroups = groups
    .map(group => ({
      ...group,
      entities: normalizedQuery
        ? group.entities.filter(entity => `${entity.name} ${entity.id}`.toLowerCase().includes(normalizedQuery))
        : group.entities
    }))
    .filter(group => group.entities.length > 0);

  return (
    <aside className="scene-graph" aria-label="Scene graph" data-testid="scene-graph">
      <div className="scene-graph__header">
        <div>
          <span>World hierarchy</span>
          <strong>Scene</strong>
        </div>
        <button type="button" onClick={onClose} aria-label="Close scene graph" title="Close scene graph">
          <X size={15} />
        </button>
      </div>

      <label className="scene-graph__search">
        <Search size={13} />
        <span className="sr-only">Filter scene objects</span>
        <input
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Find an object…"
          aria-label="Filter scene objects"
        />
      </label>

      <div className="scene-graph__tree" role="tree" aria-label={runtime.document.name}>
        <div className="scene-graph__root">
          <ChevronDown size={13} />
          <Box size={13} />
          <strong>{runtime.document.name}</strong>
          <span>{Object.keys(runtime.document.entities).length}</span>
        </div>

        {visibleGroups.map(group => (
          <div className="scene-graph__group" role="group" key={group.id} aria-label={group.label}>
            <div className="scene-graph__group-label">
              <ChevronDown size={12} />
              <span>{group.label}</span>
              <small>{group.entities.length}</small>
            </div>
            {group.entities.map(entity => {
              const dynamic = isDynamic(entity);
              const selected = entity.id === selectedEntityId;
              return (
                <button
                  type="button"
                  role="treeitem"
                  aria-selected={selected}
                  className={`scene-graph__entity ${selected ? 'selected' : ''}`}
                  key={entity.id}
                  data-entity-id={entity.id}
                  onClick={() => setSelectedEntityId(entity.id)}
                  onDoubleClick={() => requestCameraFocus(entity.id)}
                  title={`${entity.name} · click to select · double-click to frame`}
                >
                  {dynamic ? <CircleDot size={12} className="dynamic" /> : <Lock size={12} />}
                  <span>{entity.name || entity.id}</span>
                  {entity.affordances?.length ? <i aria-label="Has interaction">●</i> : null}
                  {selected ? (
                    <span className="scene-graph__focus" aria-hidden="true">
                      <Focus size={12} />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}

        {visibleGroups.length === 0 && <p className="scene-graph__empty">No matching objects</p>}
      </div>
      <p className="scene-graph__help">Click to select · double-click to frame</p>
    </aside>
  );
}
