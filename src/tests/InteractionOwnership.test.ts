import { beforeEach, describe, expect, it } from 'vitest';
import angryBirdsWorld from '../worlds/angry-birds/angry-birds.world.json';
import inclineWorld from '../worlds/skateboard-incline/skateboard.world.json';
import {
  AdjustAngleAffordanceSchema,
  CanonicalWorldDocumentSchema,
  VisualMeshCapabilitySchema
} from '../core/document/schema';
import { normalizeWorldDocument, validateSemanticCompatibility, validateWorldDocument } from '../core/document/pipeline';
import {
  isDirectPhysicsDraggable,
  isLearnerSelectableEntity,
  isProjectedAnchorOccluded,
  visualMeshBlocksPointer
} from '../adapters/input/EntityInteractionPolicy';
import { useAppStore } from '../ui/store';

function canonical(raw: unknown) {
  const validated = validateWorldDocument(raw);
  validateSemanticCompatibility(validated);
  return normalizeWorldDocument(validated).document;
}

describe('learner interaction ownership and occlusion', () => {
  beforeEach(() => {
    useAppStore.setState({
      selectedEntityId: null,
      hoveredEntityId: null,
      activePointerInteraction: null,
      interactionMode: 'interact',
      isTransforming: false,
      isDraggingEntity: false,
      isDraggingAngleHandle: false
    });
  });

  it('keeps passive staging geometry out of Interact selections', () => {
    const document = canonical(angryBirdsWorld);
    expect(isLearnerSelectableEntity(document.entities['ground-plane'], document)).toBe(false);
    expect(isLearnerSelectableEntity(document.entities['slingshot-frame'], document)).toBe(false);
    expect(isLearnerSelectableEntity(document.entities['wood-left'], document)).toBe(false);
    expect(isLearnerSelectableEntity(document.entities['pig-target'], document)).toBe(true);
    expect(isLearnerSelectableEntity(document.entities['bird-red'], document)).toBe(true);
  });

  it('reserves projection-driven subjects for their visible handle', () => {
    const document = canonical(angryBirdsWorld);
    expect(isDirectPhysicsDraggable(document.entities['bird-red'])).toBe(false);
    expect(isDirectPhysicsDraggable(document.entities['pig-target'])).toBe(true);
    expect(isDirectPhysicsDraggable(document.entities['wood-left'])).toBe(false);
  });

  it('hands a launched projection subject back to ordinary physics dragging', () => {
    const document = canonical(angryBirdsWorld);
    const bird = document.entities['bird-red'];
    const launchedBird = {
      ...bird,
      capabilities: bird.capabilities.filter(capability => capability.type !== 'physics.spring'),
      affordances: bird.affordances?.filter(affordance => affordance.type !== 'projection-gesture')
    };

    expect(isDirectPhysicsDraggable(bird)).toBe(false);
    expect(isDirectPhysicsDraggable(launchedBird)).toBe(true);
    expect(isLearnerSelectableEntity(launchedBird, {
      ...document,
      entities: { ...document.entities, 'bird-red': launchedBird }
    })).toBe(true);
  });

  it('lets translucent volumes pass pointer hits while opaque meshes occlude', () => {
    const translucent = VisualMeshCapabilitySchema.parse({
      id: 'water',
      type: 'visual.mesh',
      shape: { type: 'box', sizeMeters: [4, 4, 4] },
      color: '#38bdf8',
      opacity: 0.35
    });
    const opaque = VisualMeshCapabilitySchema.parse({
      id: 'wall',
      type: 'visual.mesh',
      shape: { type: 'box', sizeMeters: [4, 4, 0.2] },
      color: '#334155'
    });
    expect(visualMeshBlocksPointer(translucent)).toBe(false);
    expect(visualMeshBlocksPointer(opaque)).toBe(true);
  });

  it('hides projected handles only behind a different opaque entity', () => {
    expect(isProjectedAnchorOccluded([
      { distance: 2, entityId: 'water', pointerOccluder: false },
      { distance: 4, entityId: 'wall', pointerOccluder: true }
    ], 6, 'ball')).toBe(true);
    expect(isProjectedAnchorOccluded([
      { distance: 5.8, entityId: 'ball', pointerOccluder: true }
    ], 6, 'ball')).toBe(false);
    expect(isProjectedAnchorOccluded([
      { distance: 6.1, entityId: 'wall', pointerOccluder: true }
    ], 6, 'ball')).toBe(false);
  });

  it('gives a drag exclusive hover ownership and clears it atomically', () => {
    const store = useAppStore.getState();
    store.setHoveredEntityId('ground-plane');
    store.setActivePointerInteraction({ kind: 'entity-drag', entityId: 'pig-target' });
    expect(useAppStore.getState().hoveredEntityId).toBe('pig-target');
    expect(useAppStore.getState().activePointerInteraction?.entityId).toBe('pig-target');

    useAppStore.getState().clearActivePointerInteraction('entity-drag');
    expect(useAppStore.getState().hoveredEntityId).toBeNull();
    expect(useAppStore.getState().activePointerInteraction).toBeNull();
  });

  it('requires explicit axis, bounds, sensitivity, and observable semantics for angle handles', () => {
    expect(() => AdjustAngleAffordanceSchema.parse({
      id: 'ambiguous-angle',
      type: 'adjust-angle',
      targetEntityId: 'ramp'
    })).toThrow();
    expect(() => CanonicalWorldDocumentSchema.parse(inclineWorld)).not.toThrow();
  });
});
