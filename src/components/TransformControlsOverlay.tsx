import { useCallback, useRef, useEffect } from 'react';
import { TransformControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import {
  registerTransformGizmoPointerHitTest,
  TransformGizmoPointerPosition
} from '../adapters/input/TransformGizmoPointerGuard';

interface TransformControlsOverlayProps {
  runtime: WorldRuntime;
}

export function TransformControlsOverlay({ runtime }: TransformControlsOverlayProps) {
  const { camera, gl } = useThree();
  const {
    selectedEntityId,
    isPlaying,
    interactionMode,
    transformMode,
    transformSpace,
    snapEnabled,
    snapTranslate,
    snapRotateDeg,
    snapScale,
    isDraggingAngleHandle,
    isDraggingEntity,
    setIsTransforming,
    setEditTransformPreview
  } = useAppStore();

  const targetGroupRef = useRef<THREE.Group>(null);
  const transformControlsRef = useRef<any>(null);
  const dragStartRef = useRef<{ position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 } | null>(null);
  const gizmoRaycasterRef = useRef(new THREE.Raycaster());
  const gizmoPointerRef = useRef(new THREE.Vector2());

  const entity = selectedEntityId ? runtime.document.entities[selectedEntityId] : null;
  const isGizmoVisible = interactionMode === 'edit'
    && !isPlaying
    && Boolean(selectedEntityId)
    && Boolean(entity)
    && !isDraggingAngleHandle
    && !isDraggingEntity;

  const gizmoClaimsPointer = useCallback((pointer: TransformGizmoPointerPosition): boolean => {
    const controls = transformControlsRef.current;
    if (!controls || !controls.enabled || controls.visible === false) return false;

    const picker = controls.gizmo?.picker?.[controls.mode];
    if (!picker) return false;

    const rect = gl.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    const normalizedPointer = gizmoPointerRef.current.set(
      ((pointer.clientX - rect.left) / rect.width) * 2 - 1,
      -((pointer.clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = gizmoRaycasterRef.current;
    camera.updateMatrixWorld();
    controls.updateMatrixWorld(true);
    raycaster.setFromCamera(normalizedPointer, camera);

    // Match TransformControls' own picker semantics: picker parents are hidden
    // presentation groups, while the currently available handle meshes remain
    // individually visible and are valid hit targets.
    return raycaster.intersectObject(picker, true).some(
      (intersection: THREE.Intersection) => intersection.object.visible
    );
  }, [camera, gl.domElement]);

  useEffect(() => {
    if (!isGizmoVisible) return;
    return registerTransformGizmoPointerHitTest(gizmoClaimsPointer);
  }, [gizmoClaimsPointer, isGizmoVisible]);

  // TransformControls and R3F use separate event pipelines. Claim the pointer
  // during DOM capture so an entity or ground mesh behind a handle cannot select
  // itself first and unmount/re-target the gizmo.
  useEffect(() => {
    if (!isGizmoVisible || !selectedEntityId) return;

    const canvas = gl.domElement;
    const handlePointerDownCapture = (event: PointerEvent) => {
      if (event.button !== 0 || !gizmoClaimsPointer(event)) return;

      const store = useAppStore.getState();
      if (store.activePointerInteraction && store.activePointerInteraction.kind !== 'transform-gizmo') {
        return;
      }

      store.setHoveredEntityId(selectedEntityId);
      store.setIsTransforming(true);
      store.setActivePointerInteraction({ kind: 'transform-gizmo', entityId: selectedEntityId });
    };

    const releaseUnstartedClaim = () => {
      const controls = transformControlsRef.current;
      const store = useAppStore.getState();
      if (store.activePointerInteraction?.kind === 'transform-gizmo' && !controls?.dragging) {
        store.clearActivePointerInteraction('transform-gizmo');
        store.setIsTransforming(false);
      }
    };

    const releaseInterruptedClaim = () => {
      const controls = transformControlsRef.current;
      if (controls?.dragging) {
        controls.pointerUp({ x: 0, y: 0, button: 0 });
      }
      releaseUnstartedClaim();
    };

    const handleNonstandardPointerMove = (event: PointerEvent) => {
      const controls = transformControlsRef.current;
      if (!controls?.dragging || (event.buttons & 1) !== 1 || event.button === -1) return;

      // The Pointer Events spec uses button=-1 for a move with no button-state
      // transition. Some embedded browsers and automation layers preserve
      // button=0 instead; normalize that input so the standard Three controls
      // do not silently discard a valid drag.
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      controls.pointerMove({
        x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
        button: -1
      });
    };

    canvas.addEventListener('pointerdown', handlePointerDownCapture, true);
    canvas.addEventListener('pointermove', handleNonstandardPointerMove, true);
    window.addEventListener('pointerup', releaseUnstartedClaim);
    window.addEventListener('pointercancel', releaseInterruptedClaim);
    window.addEventListener('blur', releaseInterruptedClaim);

    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDownCapture, true);
      canvas.removeEventListener('pointermove', handleNonstandardPointerMove, true);
      window.removeEventListener('pointerup', releaseUnstartedClaim);
      window.removeEventListener('pointercancel', releaseInterruptedClaim);
      window.removeEventListener('blur', releaseInterruptedClaim);
    };
  }, [gizmoClaimsPointer, gl.domElement, isGizmoVisible, selectedEntityId]);

  const applyLiveTransform = useCallback(() => {
    if (!targetGroupRef.current || !selectedEntityId) return;
    const p = targetGroupRef.current.position;
    const q = targetGroupRef.current.quaternion;
    const s = targetGroupRef.current.scale;
    setEditTransformPreview({
      entityId: selectedEntityId,
      position: [p.x, p.y, p.z],
      rotation: [q.x, q.y, q.z, q.w],
      scale: [s.x, s.y, s.z]
    });
    if (!runtime.physics) return;
    const state = runtime.physics.getPhysicsState(selectedEntityId);
    if (!state) return;
    runtime.physics.setPhysicsState(selectedEntityId, {
      ...state,
      position: [p.x, p.y, p.z],
      rotation: [q.x, q.y, q.z, q.w],
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0]
    });
  }, [runtime, selectedEntityId, setEditTransformPreview]);

  const commitTransform = useCallback(() => {
    if (!targetGroupRef.current || !selectedEntityId) return;
    const p = targetGroupRef.current.position;
    const q = targetGroupRef.current.quaternion;
    const s = targetGroupRef.current.scale;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (start && start.position.distanceTo(p) < 1e-5 && start.quaternion.angleTo(q) < 1e-5 && start.scale.distanceTo(s) < 1e-5) {
      return;
    }

    const mag = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    const normQ: [number, number, number, number] = mag > 1e-8
      ? [q.x / mag, q.y / mag, q.z / mag, q.w / mag]
      : [0, 0, 0, 1];

    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: selectedEntityId,
      patch: {
        transform: {
          position: [Number(p.x.toFixed(4)), Number(p.y.toFixed(4)), Number(p.z.toFixed(4))],
          rotation: { type: 'quaternion', value: normQ },
          scale: [Number(s.x.toFixed(4)), Number(s.y.toFixed(4)), Number(s.z.toFixed(4))]
        }
      }
    });
  }, [runtime, selectedEntityId]);

  // Use the native TransformControls events so live physics projection and the
  // canonical command commit follow the same drag lifecycle.
  useEffect(() => {
    const controls = transformControlsRef.current;
    if (!controls) return;

    const handleDragging = (e: any) => {
      setIsTransforming(!!e.value);
    };

    const handleMouseDown = () => {
      if (targetGroupRef.current) {
        dragStartRef.current = {
          position: targetGroupRef.current.position.clone(),
          quaternion: targetGroupRef.current.quaternion.clone(),
          scale: targetGroupRef.current.scale.clone()
        };
      }
      setIsTransforming(true);
      if (selectedEntityId) {
        useAppStore.getState().setActivePointerInteraction({ kind: 'transform-gizmo', entityId: selectedEntityId });
      }
    };

    const handleMouseUp = () => {
      applyLiveTransform();
      commitTransform();
      setEditTransformPreview(null);
      setIsTransforming(false);
      useAppStore.getState().clearActivePointerInteraction('transform-gizmo');
    };

    controls.addEventListener('dragging-changed', handleDragging);
    controls.addEventListener('mouseDown', handleMouseDown);
    controls.addEventListener('mouseUp', handleMouseUp);
    controls.addEventListener('objectChange', applyLiveTransform);

    return () => {
      controls.removeEventListener('dragging-changed', handleDragging);
      controls.removeEventListener('mouseDown', handleMouseDown);
      controls.removeEventListener('mouseUp', handleMouseUp);
      controls.removeEventListener('objectChange', applyLiveTransform);
      setEditTransformPreview(null);
      setIsTransforming(false);
      useAppStore.getState().clearActivePointerInteraction('transform-gizmo');
    };
  }, [applyLiveTransform, commitTransform, entity, isPlaying, selectedEntityId, setEditTransformPreview, setIsTransforming]);

  // Keep target group synced with the canonical entity transform when not dragging
  useEffect(() => {
    if (!targetGroupRef.current || !entity) return;

    let pos: [number, number, number] = [0, 0, 0];
    let quat: [number, number, number, number] = [0, 0, 0, 1];
    let scale: [number, number, number] = entity.transform?.scale ?? [1, 1, 1];

    if (runtime.physics && selectedEntityId) {
      const physTransform = runtime.physics.getTransform(selectedEntityId);
      if (physTransform) {
        pos = physTransform.position;
        quat = physTransform.rotation;
      } else if (entity.transform) {
        if (entity.transform.position) pos = entity.transform.position;
        if (entity.transform.rotation?.type === 'quaternion') quat = entity.transform.rotation.value;
      }
    } else if (entity.transform) {
      if (entity.transform.position) pos = entity.transform.position;
      if (entity.transform.rotation?.type === 'quaternion') quat = entity.transform.rotation.value;
      if (entity.transform.scale) scale = entity.transform.scale;
    }

    targetGroupRef.current.position.set(pos[0], pos[1], pos[2]);
    targetGroupRef.current.quaternion.set(quat[0], quat[1], quat[2], quat[3]);
    targetGroupRef.current.scale.set(scale[0], scale[1], scale[2]);
  }, [entity, isPlaying, selectedEntityId, runtime]);

  // Keep the gizmo mounted during its own drag. Unmounting it when
  // `isTransforming` flips true aborts manipulation before mouse-up can commit.
  if (!isGizmoVisible || !selectedEntityId || !entity) {
    return null;
  }

  const translationSnap = snapEnabled ? snapTranslate : null;
  const rotationSnap = snapEnabled ? (snapRotateDeg * Math.PI) / 180 : null;
  const scaleSnap = snapEnabled ? snapScale : null;

  return (
    <>
      <group ref={targetGroupRef} />
      <TransformControls
        ref={transformControlsRef}
        {...({
          object: targetGroupRef,
          domElement: gl.domElement,
          mode: transformMode,
          space: transformSpace,
          size: 0.72,
          translationSnap,
          rotationSnap,
          scaleSnap
        } as any)}
      />
    </>
  );

}
