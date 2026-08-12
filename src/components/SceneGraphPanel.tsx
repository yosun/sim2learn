import { useMemo, useState } from 'react';
import { Box, ChevronDown, CircleDot, Focus, Lock, Search, X } from 'lucide-react';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import { buildSceneGroups, isDynamicEntity } from './SceneGraphModel';

interface SceneGraphPanelProps {
  runtime: WorldRuntime;
  onClose: () => void;
}

export function SceneGraphPanel({ runtime, onClose }: SceneGraphPanelProps) {
  const [query, setQuery] = useState('');
  const selectedEntityId = useAppStore(state => state.selectedEntityId);
  const setSelectedEntityId = useAppStore(state => state.setSelectedEntityId);
  const requestCameraFocus = useAppStore(state => state.requestCameraFocus);
  const groups = useMemo(() => buildSceneGroups(runtime), [runtime]);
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
              const dynamic = isDynamicEntity(entity);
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
