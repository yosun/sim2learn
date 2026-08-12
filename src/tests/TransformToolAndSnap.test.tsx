import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from '../ui/store';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import SkateboardDocument from '../worlds/skateboard-incline/skateboard.world.json';
import { CanonicalWorldDocumentSchema } from '../core/document/schema';

describe('Transform Tool & Snap Abilities in Default Edit Mode', () => {
  beforeEach(() => {
    // Reset AppStore defaults
    useAppStore.setState({
      selectedEntityId: null,
      isPlaying: false,
      transformMode: 'translate',
      snapEnabled: true,
      snapTranslate: 0.5,
      snapRotateDeg: 15,
      snapScale: 0.1,
      isTransforming: false,
      isDraggingAngleHandle: false,
      isDraggingEntity: false
    });
  });

  describe('AppStore Transform & Snap State Management', () => {
    it('initializes with default transform mode (translate) and snap enabled (0.5m, 15deg)', () => {
      const state = useAppStore.getState();
      expect(state.isPlaying).toBe(false);
      expect(state.transformMode).toBe('translate');
      expect(state.snapEnabled).toBe(true);
      expect(state.snapTranslate).toBe(0.5);
      expect(state.snapRotateDeg).toBe(15);
      expect(state.snapScale).toBe(0.1);
    });

    it('allows changing transform mode between translate, rotate, and scale', () => {
      useAppStore.getState().setTransformMode('rotate');
      expect(useAppStore.getState().transformMode).toBe('rotate');

      useAppStore.getState().setTransformMode('scale');
      expect(useAppStore.getState().transformMode).toBe('scale');

      useAppStore.getState().setTransformMode('translate');
      expect(useAppStore.getState().transformMode).toBe('translate');
    });

    it('toggles snap enabled state and updates step values', () => {
      useAppStore.getState().toggleSnapEnabled();
      expect(useAppStore.getState().snapEnabled).toBe(false);

      useAppStore.getState().toggleSnapEnabled();
      expect(useAppStore.getState().snapEnabled).toBe(true);

      useAppStore.getState().setSnapTranslate(1.0);
      expect(useAppStore.getState().snapTranslate).toBe(1.0);

      useAppStore.getState().setSnapRotateDeg(45);
      expect(useAppStore.getState().snapRotateDeg).toBe(45);

      useAppStore.getState().setSnapScale(0.25);
      expect(useAppStore.getState().snapScale).toBe(0.25);
    });
  });

  describe('Transactional Document Transform Updates', () => {
    it('commits canonical entity.update transform commands with normalized quaternions', () => {
      const validDoc = CanonicalWorldDocumentSchema.parse(SkateboardDocument);
      const runtime = new WorldRuntime(validDoc);

      const targetEntityId = 'skateboard-1';
      const initialPos = runtime.document.entities[targetEntityId].transform?.position;
      expect(initialPos).toBeDefined();

      // Dispatch a transform move command (simulating transform gizmo drag completion)
      const newPos: [number, number, number] = [2.5, 1.0, 0.0];
      const normQ: [number, number, number, number] = [0, 0.7071, 0, 0.7071];

      runtime.dispatchCommand({
        type: 'entity.update',
        entityId: targetEntityId,
        patch: {
          transform: {
            position: newPos,
            rotation: {
              type: 'quaternion',
              value: normQ
            },
            scale: [1, 1, 1]
          }
        }
      });

      const updatedEntity = runtime.document.entities[targetEntityId];
      expect(updatedEntity.transform?.position).toEqual([2.5, 1.0, 0.0]);
      expect(updatedEntity.transform?.rotation).toEqual({
        type: 'quaternion',
        value: [0, 0.7071, 0, 0.7071]
      });

      // Verify transaction history for Undo
      expect(runtime.commands.getHistoryIndex()).toBe(0);
      runtime.commands.undo();

      const undoneEntity = runtime.document.entities[targetEntityId];
      expect(undoneEntity.transform?.position).toEqual(initialPos);

      // Verify Redo
      runtime.commands.redo();
      expect(runtime.document.entities[targetEntityId].transform?.position).toEqual([2.5, 1.0, 0.0]);
    });

    it('tracks isDraggingAngleHandle state to suppress gizmo conflicts during angle handle drag', () => {
      expect(useAppStore.getState().isDraggingAngleHandle).toBe(false);

      useAppStore.getState().setIsDraggingAngleHandle(true);
      expect(useAppStore.getState().isDraggingAngleHandle).toBe(true);

      useAppStore.getState().setIsDraggingAngleHandle(false);
      expect(useAppStore.getState().isDraggingAngleHandle).toBe(false);
    });

    it('keeps transform-gizmo dragging distinct from object and angle-handle drags', () => {
      useAppStore.getState().setIsTransforming(true);
      expect(useAppStore.getState().isTransforming).toBe(true);
      expect(useAppStore.getState().isDraggingEntity).toBe(false);
      expect(useAppStore.getState().isDraggingAngleHandle).toBe(false);

      useAppStore.getState().setIsTransforming(false);
      useAppStore.getState().setIsDraggingEntity(true);
      expect(useAppStore.getState().isTransforming).toBe(true);
      expect(useAppStore.getState().isDraggingEntity).toBe(true);
    });
  });
});
