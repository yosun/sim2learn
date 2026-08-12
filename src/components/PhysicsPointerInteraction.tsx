import { useState, useRef, useMemo, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import { SpringCapability } from '../core/document/schema';
import { isDirectPhysicsDraggable } from '../adapters/input/EntityInteractionPolicy';
import { estimatePointerReleaseVelocity, PointerMotionSample } from '../adapters/input/DirectManipulation';

interface PhysicsPointerInteractionProps {
  runtime: WorldRuntime;
}

export function PhysicsPointerInteraction({ runtime }: PhysicsPointerInteractionProps) {
  const lineObject = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 4 });
    const line = new THREE.Line(geom, mat);
    line.visible = false;
    return line;
  }, []);

  // Sync mouse drag visual lines to R3F rendering loop
  useFrame(() => {
    if (!runtime.physics) return;

    const entities = Object.values(runtime.document.entities || {});
    for (const ent of entities) {
      const target = runtime.physics.getMouseDragTarget?.(ent.id);
      const transform = runtime.physics.getTransform(ent.id);
      
      if (target && transform) {
        const posArr = new Float32Array([
          transform.position[0], transform.position[1], transform.position[2],
          target[0], target[1], target[2]
        ]);
        lineObject.geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
        lineObject.geometry.attributes.position.needsUpdate = true;
        lineObject.visible = true;
        return;
      }
    }

    lineObject.visible = false;
  });

  return <primitive object={lineObject} />;
}

export function usePhysicsPointerHandlers(entityId: string, runtime: WorldRuntime) {
  const { isPlaying, interactionMode } = useAppStore();
  const { camera, gl } = useThree();
  const [isDragging, setIsDragging] = useState(false);
  const hoveredEntityId = useAppStore(state => state.hoveredEntityId);
  const activePointerInteraction = useAppStore(state => state.activePointerInteraction);

  const dragPlaneRef = useRef(new THREE.Plane());
  const dragTargetRef = useRef(new THREE.Vector3());
  const startPosRef = useRef(new THREE.Vector3());
  const dragOffsetRef = useRef(new THREE.Vector3());
  const startClientRef = useRef({ x: 0, y: 0 });
  const dragMovedRef = useRef(false);
  const directManipulationStartedRef = useRef(false);
  const pointerMotionSamplesRef = useRef<PointerMotionSample[]>([]);

  const entity = runtime.document.entities[entityId];
  const entityCapabilities = entity?.capabilities;
  const rbCap = entityCapabilities?.find((c: any) => c.type === 'physics.rigidBody') as any;
  const springCap = entityCapabilities?.find((c: any) => c.type === 'physics.spring') as SpringCapability | undefined;
  const isDynamic = rbCap && !rbCap.isStatic;
  const isDraggable = entity ? isDirectPhysicsDraggable(entity) : false;
  const isHovered = hoveredEntityId === entityId;

  useEffect(() => {
    const canvas = gl.domElement;
    if (activePointerInteraction?.kind === 'entity-drag' && activePointerInteraction.entityId === entityId) {
      canvas.style.cursor = 'grabbing';
    } else if (isHovered) {
      canvas.style.cursor = isDraggable ? 'grab' : 'pointer';
    }

    return () => {
      const state = useAppStore.getState();
      const stillOwnsCursor = state.hoveredEntityId === entityId || state.activePointerInteraction?.entityId === entityId;
      if (stillOwnsCursor && (canvas.style.cursor === 'grabbing' || canvas.style.cursor === 'grab' || canvas.style.cursor === 'pointer')) {
        canvas.style.cursor = '';
      }
    };
  }, [activePointerInteraction, entityId, gl.domElement, isDraggable, isHovered, isPlaying]);

  // Window-level pointer listeners during active drag
  useEffect(() => {
    if (!isDragging) return;

    const handleWindowPointerMove = (e: PointerEvent) => {
      if (!runtime.physics || !gl.domElement) return;

      if (!dragMovedRef.current) {
        const screenDistance = Math.hypot(
          e.clientX - startClientRef.current.x,
          e.clientY - startClientRef.current.y
        );
        if (screenDistance < 5) return;
        dragMovedRef.current = true;
        if (isPlaying && !springCap) {
          directManipulationStartedRef.current = runtime.physics.beginDirectManipulation?.(entityId) ?? false;
          const current = runtime.physics.getTransform(entityId)?.position;
          if (directManipulationStartedRef.current && current) {
            pointerMotionSamplesRef.current = [{ position: [...current], timeMs: performance.now() }];
          }
        }
      }

      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(x, y), camera);
      const intersection = new THREE.Vector3();

      if (raycaster.ray.intersectPlane(dragPlaneRef.current, intersection)) {
        intersection.add(dragOffsetRef.current);
        dragTargetRef.current.copy(intersection);
        if (isPlaying) {
          const target: [number, number, number] = [intersection.x, intersection.y, intersection.z];
          if (directManipulationStartedRef.current) {
            runtime.physics.updateDirectManipulation?.(entityId, target);
            const now = performance.now();
            pointerMotionSamplesRef.current.push({ position: target, timeMs: now });
            pointerMotionSamplesRef.current = pointerMotionSamplesRef.current.filter(sample => now - sample.timeMs <= 220);
          } else {
            runtime.physics.setMouseDragTarget?.(
              entityId,
              target,
              springCap ? 600 : 400
            );
          }
        } else {
          const state = runtime.physics.getPhysicsState(entityId);
          if (state) {
            runtime.physics.setPhysicsState(entityId, {
              ...state,
              position: [intersection.x, intersection.y, intersection.z],
              linearVelocity: [0, 0, 0],
              angularVelocity: [0, 0, 0]
            });
          }
        }
      }
    };

    const handleWindowPointerUp = (event: PointerEvent | Event) => {
      const moved = dragMovedRef.current;
      dragMovedRef.current = false;
      setIsDragging(false);
      useAppStore.getState().setIsDraggingEntity(false);
      useAppStore.getState().clearActivePointerInteraction('entity-drag');


      if (!runtime.physics) return;

      if (directManipulationStartedRef.current) {
        const target = runtime.physics.getDirectManipulationTarget?.(entityId);
        if (target) {
          pointerMotionSamplesRef.current.push({ position: target, timeMs: performance.now() });
        }
        runtime.physics.endDirectManipulation?.(
          entityId,
          event.type === 'pointerup'
            ? estimatePointerReleaseVelocity(pointerMotionSamplesRef.current)
            : [0, 0, 0]
        );
        directManipulationStartedRef.current = false;
        pointerMotionSamplesRef.current = [];
        runtime.physics.clearMouseDragTarget?.(entityId);
        return;
      }

      // Slingshot release launch logic
      if (springCap && isPlaying && moved) {
        const transform = runtime.physics.getTransform(entityId);
        const curPos = transform?.position || [0, 0, 0];
        
        const pullVec = new THREE.Vector3(
          startPosRef.current.x - curPos[0],
          startPosRef.current.y - curPos[1],
          startPosRef.current.z - curPos[2]
        );

        const pullDist = pullVec.length();
        if (pullDist > 0.05) {
          pullVec.normalize();
          const launchSpeed = Math.min(pullDist * 20, 50);
          const impulseVec: [number, number, number] = [
            pullVec.x * launchSpeed,
            pullVec.y * launchSpeed,
            pullVec.z * launchSpeed
          ];

          runtime.physics.clearMouseDragTarget?.(entityId);
          
          const state = runtime.physics.getPhysicsState(entityId);
          if (state) {
            runtime.physics.setPhysicsState(entityId, {
              ...state,
              linearVelocity: impulseVec,
              angularVelocity: [0, 0, 0]
            });
          }

          // Detach spring capability on launch so projectile flies freely without elastic tethering
          const remainingCaps = (entityCapabilities || []).filter((c: any) => c.type !== 'physics.spring');
          runtime.dispatchCommand({
            type: 'entity.update',
            entityId,
            patch: { capabilities: remainingCaps }
          });
        } else {
          runtime.physics.clearMouseDragTarget?.(entityId);
        }
      } else {
        runtime.physics.clearMouseDragTarget?.(entityId);
      }
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    window.addEventListener('blur', handleWindowPointerUp);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
      window.removeEventListener('blur', handleWindowPointerUp);
      runtime.physics?.clearMouseDragTarget?.(entityId);
      if (directManipulationStartedRef.current) {
        runtime.physics?.endDirectManipulation?.(entityId, [0, 0, 0]);
        directManipulationStartedRef.current = false;
      }
      pointerMotionSamplesRef.current = [];
      const state = useAppStore.getState();
      if (state.activePointerInteraction?.kind === 'entity-drag' && state.activePointerInteraction.entityId === entityId) {
        state.clearActivePointerInteraction('entity-drag');
      }
    };
  }, [isDragging, camera, entityId, entityCapabilities, gl.domElement, isPlaying, runtime, runtime.physics, springCap]);

  const onPointerDown = (e: any) => {
    // Direct learner manipulation remains available while paused so a moving
    // body can be stabilized, framed, and repositioned before physics resumes.
    const store = useAppStore.getState();
    if (interactionMode !== 'interact' || !isDraggable || !runtime.physics || store.isTransforming || store.activePointerInteraction) return;
    
    e.stopPropagation();
    setIsDragging(true);
    store.setIsDraggingEntity(true);
    store.setActivePointerInteraction({ kind: 'entity-drag', entityId });
    store.setSelectedEntityId(entityId);


    // Use e.point (R3F world intersection point) or physics position
    const transform = runtime.physics.getTransform(entityId);
    const physicsPos = transform?.position ? new THREE.Vector3(...transform.position) : new THREE.Vector3(0, 0, 0);
    const clickPoint = e.point ? e.point.clone() : physicsPos;
    // Launch distance is measured from the body centre, not the surface hit
    // point. A simple click therefore selects without accidentally launching.
    startPosRef.current.copy(physicsPos);
    startClientRef.current = { x: e.clientX, y: e.clientY };
    dragMovedRef.current = false;
    directManipulationStartedRef.current = false;
    pointerMotionSamplesRef.current = [];
    dragOffsetRef.current.copy(physicsPos).sub(clickPoint);

    // Create drag plane parallel to camera view plane passing through 3D click point
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    dragPlaneRef.current.setFromNormalAndCoplanarPoint(camDir.negate(), clickPoint);

    // Wait for a short screen-space threshold before moving physics. A click is
    // therefore a reliable selection action and a drag does not jump the body
    // centre to the surface point that happened to be hit.
  };

  return {
    isHovered,
    isDragging,
    isDynamic: Boolean(isDynamic),
    isDraggable,
    handlers: {
      onPointerOver: () => {
        const state = useAppStore.getState();
        if (state.interactionMode === 'orbit' || state.activePointerInteraction) return;
        state.setHoveredEntityId(entityId);
      },
      onPointerOut: () => {
        const state = useAppStore.getState();
        if (state.hoveredEntityId === entityId && !state.activePointerInteraction) {
          state.setHoveredEntityId(null);
        }
      },
      onPointerDown
    }
  };
}
