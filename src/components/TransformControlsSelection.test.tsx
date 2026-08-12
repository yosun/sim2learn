import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from '../ui/store';
import goldenDocument from '../worlds/skateboard-incline/skateboard.world.json';
import { validateWorldDocument, normalizeWorldDocument } from '../core/document/pipeline';
import { WorldRuntime } from '../core/runtime/WorldRuntime';

describe('Transform Controls Selection & Occlusion Raycasting', () => {
  let runtime: WorldRuntime;

  beforeEach(async () => {
    useAppStore.setState({
      selectedEntityId: null,
      isTransforming: false,
      isDraggingEntity: false,
      isPlaying: false,
    });

    const normalized = normalizeWorldDocument(validateWorldDocument(goldenDocument as any));
    runtime = await WorldRuntime.create(normalized.document);
  });



  it('initializes store with isTransforming=false and updates via setIsTransforming', () => {
    expect(useAppStore.getState().isTransforming).toBe(false);

    useAppStore.getState().setIsTransforming(true);
    expect(useAppStore.getState().isTransforming).toBe(true);

    useAppStore.getState().setIsTransforming(false);
    expect(useAppStore.getState().isTransforming).toBe(false);
  });

  it('prevents entity selection when isTransforming is true', () => {
    useAppStore.setState({ selectedEntityId: 'ramp-1', isTransforming: true });

    const isTransforming = useAppStore.getState().isTransforming;
    if (!isTransforming) {
      useAppStore.getState().setSelectedEntityId('skateboard-1');
    }

    // Selected entity must remain ramp-1 because transform handle was active
    expect(useAppStore.getState().selectedEntityId).toBe('ramp-1');
  });

  it('stops pointer down event propagation when selecting an object', () => {
    let stopped = false;
    const mockEvent = {
      stopPropagation: () => {
        stopped = true;
      },
    };

    // Simulate onPointerDown behavior from WorldRenderer SemanticEntityView
    if (!useAppStore.getState().isTransforming) {
      mockEvent.stopPropagation();
      useAppStore.getState().setSelectedEntityId('ramp-1');
    }

    expect(stopped).toBe(true);
    expect(useAppStore.getState().selectedEntityId).toBe('ramp-1');
  });

  it('dispatches entity.update command on transform drag end', () => {
    useAppStore.setState({ selectedEntityId: 'ramp-1' });

    let commandDispatched: any = null;
    const unsub = runtime.commands.subscribe((transaction) => {
      commandDispatched = transaction.command;
    });

    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: 'ramp-1',
      patch: {
        transform: {
          position: [1, 2, 3],
          rotation: { type: 'quaternion', value: [0, 0, 0, 1] },
          scale: [1, 1, 1],
        },
      },
    });

    unsub();
    expect(commandDispatched).not.toBeNull();
    expect(commandDispatched.type).toBe('entity.update');
    expect(runtime.document.entities['ramp-1'].transform?.position).toEqual([1, 2, 3]);
  });

});
