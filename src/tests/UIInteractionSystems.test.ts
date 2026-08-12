import { beforeEach, describe, expect, it } from 'vitest';
import angryBirdsWorld from '../worlds/angry-birds/angry-birds.world.json';
import { normalizeWorldDocument, validateSemanticCompatibility, validateWorldDocument } from '../core/document/pipeline';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { buildSceneGroups } from '../components/SceneGraphModel';
import { useAppStore } from '../ui/store';

function angryBirdsDocument() {
  const validated = validateWorldDocument(angryBirdsWorld);
  validateSemanticCompatibility(validated);
  return normalizeWorldDocument(validated).document;
}

describe('UI interaction recovery and scene selection contracts', () => {
  beforeEach(() => {
    useAppStore.setState({
      selectedEntityId: null,
      hoveredEntityId: null,
      activePointerInteraction: null,
      cameraHomeRequestId: 0,
      cameraFocusRequest: null,
      isCameraAtInteractionView: true,
      sceneGraphOpen: false,
      transformMode: 'translate',
      transformSpace: 'world',
      editTransformPreview: null
    });
  });

  it('protects authored initial conditions from consumed runtime gestures', () => {
    const document = angryBirdsDocument();
    const runtime = new WorldRuntime(document);
    const initialAffordances = runtime.getInitialDocument().entities['bird-red'].affordances;
    expect(initialAffordances?.some(affordance => affordance.type === 'projection-gesture')).toBe(true);

    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: 'bird-red',
      patch: { affordances: [] }
    });

    expect(runtime.document.entities['bird-red'].affordances).toEqual([]);
    expect(runtime.getInitialDocument().entities['bird-red'].affordances).toEqual(initialAffordances);
  });

  it('returns a defensive copy of the initial document', () => {
    const runtime = new WorldRuntime(angryBirdsDocument());
    const first = runtime.getInitialDocument();
    first.entities['bird-red'].name = 'Changed outside runtime';
    expect(runtime.getInitialDocument().entities['bird-red'].name).toBe('Red Bird Projectile');
  });

  it('scene graph exposes every entity exactly once and keeps passive geometry selectable', () => {
    const runtime = new WorldRuntime(angryBirdsDocument());
    const groups = buildSceneGroups(runtime);
    const entityIds = groups.flatMap(group => group.entities.map(entity => entity.id));
    expect(entityIds).toHaveLength(Object.keys(runtime.document.entities).length);
    expect(new Set(entityIds).size).toBe(entityIds.length);
    expect(entityIds).toContain('ground-plane');
    expect(entityIds).toContain('bird-red');
    expect(entityIds).toContain('pig-target');
  });

  it('models camera home, focus, scene graph, transform space, and live preview explicitly', () => {
    const store = useAppStore.getState();
    store.setIsCameraAtInteractionView(false);
    store.requestCameraFocus('pig-target');
    expect(useAppStore.getState().cameraFocusRequest?.entityId).toBe('pig-target');

    store.requestCameraHome();
    expect(useAppStore.getState().cameraHomeRequestId).toBe(1);
    expect(useAppStore.getState().cameraFocusRequest).toBeNull();

    store.setSceneGraphOpen(true);
    store.setTransformSpace('local');
    store.setEditTransformPreview({
      entityId: 'pig-target',
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
      scale: [1.2, 1.2, 1.2]
    });
    expect(useAppStore.getState()).toMatchObject({
      sceneGraphOpen: true,
      transformSpace: 'local',
      editTransformPreview: { entityId: 'pig-target', scale: [1.2, 1.2, 1.2] }
    });
  });
});
