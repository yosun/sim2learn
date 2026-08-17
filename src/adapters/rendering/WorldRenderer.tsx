import { useCallback, useRef, useState, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { WorldRuntime } from '../../core/runtime/WorldRuntime';
import { AdjustAngleAffordance, EntityDefinition, VisualMeshCapability, ColliderCapability, VisualTrajectoryTrailCapability, readArticulatedAssemblyMetadata, SpringCapability } from '../../core/document/schema';
import { useAppStore } from '../../ui/store';
import * as THREE from 'three';
import { isLearnerSelectableEntity, visualMeshBlocksPointer } from '../input/EntityInteractionPolicy';
import { transformGizmoClaimsPointer } from '../input/TransformGizmoPointerGuard';

import { VectorOverlayRenderer } from '../../components/VectorOverlayView';
import { TransformControlsOverlay } from '../../components/TransformControlsOverlay';
import { usePhysicsPointerHandlers } from '../../components/PhysicsPointerInteraction';
import { PhysicsPointerInteraction } from '../../components/PhysicsPointerOverlay';
import { ProjectionGestureOverlay } from '../../components/ProjectionGestureOverlay';
import { projectSpringEndpoints } from './SpringProjection';
import { CausalRepresentations } from './CausalRepresentation';

interface WorldRendererProps {
  runtime: WorldRuntime;
}

export function WorldRenderer({ runtime }: WorldRendererProps) {
  const [, setRevision] = useState(0);

  useEffect(() => {
    const unsub = runtime.commands.subscribe(() => {
      setRevision(r => r + 1);
    });
    return unsub;
  }, [runtime]);

  const entities = Object.values(runtime.document.entities);
  const modules = runtime.document.installedModules || [];
  const trajectoryCapabilities = entities.flatMap(entity =>
    entity.capabilities
      .filter((cap): cap is VisualTrajectoryTrailCapability => cap.type === 'visual.trajectoryTrail')
      .map(capability => ({ entity, capability }))
  );
  const springCapabilities = entities.flatMap(entity =>
    entity.capabilities
      .filter((cap): cap is SpringCapability => cap.type === 'physics.spring')
      .map(capability => ({ entityId: entity.id, capability }))
  );

  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[10, 10, 5]} intensity={1} />
      
      {entities.map((entity) => (
        <SemanticEntityView key={entity.id} entity={entity} runtime={runtime} />
      ))}

      {trajectoryCapabilities.map(({ entity, capability }) => (
        <TrajectoryTrailView
          key={`${entity.id}:${capability.id}`}
          entityId={entity.id}
          capability={capability}
          runtime={runtime}
        />
      ))}

      {springCapabilities.map(({ entityId, capability }) => (
        <SpringCableView
          key={`${entityId}:${capability.id}`}
          entityId={entityId}
          capability={capability}
          runtime={runtime}
        />
      ))}

      <ExperimentVariantAnnotations runtime={runtime} />
      
      {modules.map((m) => (
        <ModulePresentations key={m.installationId} installation={m} runtime={runtime} />
      ))}

      <VectorOverlayRenderer runtime={runtime} />
      <TransformControlsOverlay runtime={runtime} />
      <PhysicsPointerInteraction runtime={runtime} />
      <ProjectionGestureOverlay runtime={runtime} />
      <CausalRepresentations runtime={runtime} />
    </>
  );
}


import { ModuleInstallation } from '../../core/document/schema';
import { ModuleRegistry } from '../../core/runtime/WorldRuntime';

function ModulePresentations({ installation }: { installation: ModuleInstallation, runtime: WorldRuntime }) {
  const def = ModuleRegistry[installation.moduleId];
  if (!def || !def.presentations) return null;

  return null;
}

interface SemanticEntityViewProps {
  entity: EntityDefinition;
  runtime: WorldRuntime;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled capability type: ${JSON.stringify(value)}`);
}

function currentAxisAngle(euler: THREE.Euler, affordance: AdjustAngleAffordance): number {
  switch (affordance.axis) {
    case 'x': return euler.x;
    case 'y': return euler.y;
    case 'z': return euler.z;
  }
}

function SemanticEntityView({ entity, runtime }: SemanticEntityViewProps) {
  const meshGroupRef = useRef<THREE.Group>(null);
  const activeBrush = useAppStore(state => state.activeBrush);
  const { isPlaying, selectedEntityId, interactionMode, activePointerInteraction, editTransformPreview } = useAppStore();
  const [dragAngleState, setDragAngleState] = useState<{
    pointerId: number;
    initialY: number;
    initialEuler: THREE.Euler;
    currentQuaternion: [number, number, number, number];
    changed: boolean;
  } | null>(null);
  const { isHovered, isDragging, isDraggable, handlers } = usePhysicsPointerHandlers(entity.id, runtime);
  const isSelected = selectedEntityId === entity.id;
  const isLearnerSelectable = isLearnerSelectableEntity(entity, runtime.document);
  const isSelectable = interactionMode === 'edit' || (interactionMode === 'interact' && isLearnerSelectable);
  const adjustAngleAffordance = entity.affordances?.find(
    (affordance): affordance is AdjustAngleAffordance => affordance.type === 'adjust-angle'
  );
  const projectionGesture = entity.affordances?.find(affordance => affordance.type === 'projection-gesture');


  useFrame(() => {
    if (!meshGroupRef.current) return;

    if (interactionMode === 'edit' && editTransformPreview?.entityId === entity.id) {
      meshGroupRef.current.position.set(...editTransformPreview.position);
      meshGroupRef.current.quaternion.set(...editTransformPreview.rotation);
      meshGroupRef.current.scale.set(...editTransformPreview.scale);
      return;
    }

    // Check for presentation layout offsets (preserves invariant physics state)
    const presentationOffsets = (runtime.document.metadata?.presentationLayout as any)?.offsets?.[entity.id] as [number, number, number] | undefined;
    const offX = presentationOffsets?.[0] ?? 0;
    const offY = presentationOffsets?.[1] ?? 0;
    const offZ = presentationOffsets?.[2] ?? 0;

    // We pull the transform from physics directly for synchronized state
    const transform = runtime.physics?.getTransform(entity.id);
    if (transform) {
      meshGroupRef.current.position.set(
        transform.position[0] + offX,
        transform.position[1] + offY,
        transform.position[2] + offZ
      );
      meshGroupRef.current.quaternion.set(transform.rotation[0], transform.rotation[1], transform.rotation[2], transform.rotation[3]);
    } else if (entity.transform?.position) {
      // Fallback to authored transform if no physics (e.g. for purely visual/static objects not in physics adapter)
      meshGroupRef.current.position.set(
        entity.transform.position[0] + offX,
        entity.transform.position[1] + offY,
        entity.transform.position[2] + offZ
      );
      if (entity.transform.rotation && entity.transform.rotation.type === "quaternion") {
        const q = entity.transform.rotation.value;
        meshGroupRef.current.quaternion.set(q[0], q[1], q[2], q[3]);
      }
    }
    const scale = entity.transform?.scale ?? [1, 1, 1];
    meshGroupRef.current.scale.set(scale[0], scale[1], scale[2]);
  });

  const handlePointerPaint = (e: any): boolean => {
    const isFrictionInstalled = (runtime.document.installedModules || []).some(
      m => m.moduleId === 'interaction.frictionPainting'
    );
    const hasPaintAffordance = entity.affordances?.some(a => a.type === 'paint-property');

    if (isFrictionInstalled && hasPaintAffordance && e.uv) {
      e.stopPropagation();

      const brush = activeBrush || { friction: 0.8, color: '#885522', label: 'Sandpaper (0.8)' };
      
      runtime.dispatchCommand({
        type: 'interaction.commit',
        interactionId: 'friction-painter',
        targetEntityId: entity.id,
        reads: [],
        writes: [`${entity.id}.surface.frictionMap`],
        result: {
          property: 'frictionMapPatch',
          u: e.uv.x,
          v: e.uv.y,
          value: brush.friction,
          color: brush.color
        }
      });
      return true;
    }
    return false;
  };

  const handleDragAngleStart = (e: any) => {
    if (!adjustAngleAffordance || useAppStore.getState().activePointerInteraction) return;
    e.stopPropagation();
    useAppStore.getState().setIsDraggingAngleHandle(true);
    useAppStore.getState().setActivePointerInteraction({ kind: 'angle-handle', entityId: entity.id });
    useAppStore.getState().setSelectedEntityId(entity.id);
    e.currentTarget.setPointerCapture?.(e.pointerId);

    const physicsRotation = runtime.physics?.getTransform(entity.id)?.rotation;
    const authoredRotation = entity.transform?.rotation?.type === 'quaternion'
      ? entity.transform.rotation.value
      : [0, 0, 0, 1] as const;
    const sourceRotation = physicsRotation || authoredRotation;
    const q = new THREE.Quaternion(...sourceRotation);
    const initialEuler = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    setDragAngleState({
      pointerId: e.pointerId,
      initialY: e.clientY,
      initialEuler,
      currentQuaternion: [q.x, q.y, q.z, q.w],
      changed: false
    });
  };

  const syncAngleObservable = useCallback((affordance: AdjustAngleAffordance, angleRadians: number) => {
    runtime.observables.set(
      affordance.observableId,
      Math.round(angleRadians * 180 / Math.PI * 10) / 10,
      'user'
    );
  }, [runtime]);

  const handleDragAngleMove = (e: any) => {
    if (!dragAngleState || !adjustAngleAffordance || e.pointerId !== dragAngleState.pointerId) return;
    e.stopPropagation();
    const initialAngle = currentAxisAngle(dragAngleState.initialEuler, adjustAngleAffordance);
    const newAngle = THREE.MathUtils.clamp(
      initialAngle - (e.clientY - dragAngleState.initialY) * adjustAngleAffordance.radiansPerScreenPixel,
      adjustAngleAffordance.minimumRadians,
      adjustAngleAffordance.maximumRadians
    );
    const nextEuler = dragAngleState.initialEuler.clone();
    nextEuler[adjustAngleAffordance.axis] = newAngle;
    const q = new THREE.Quaternion().setFromEuler(nextEuler).normalize();
    const state = runtime.physics?.getPhysicsState(entity.id);
    if (state) {
      runtime.physics?.setPhysicsState(entity.id, {
        ...state,
        rotation: [q.x, q.y, q.z, q.w],
        linearVelocity: [0, 0, 0],
        angularVelocity: [0, 0, 0]
      });
    }
    syncAngleObservable(adjustAngleAffordance, newAngle);
    setDragAngleState({
      ...dragAngleState,
      currentQuaternion: [q.x, q.y, q.z, q.w],
      changed: Math.abs(newAngle - initialAngle) > 1e-5
    });
  };

  const handleDragAngleEnd = (e: any) => {
    if (!dragAngleState || !adjustAngleAffordance || e.pointerId !== dragAngleState.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (dragAngleState.changed) {
      const transform = runtime.physics?.getTransform(entity.id);
      const authored = entity.transform;
      runtime.dispatchCommand({
        type: 'entity.update',
        entityId: entity.id,
        patch: {
          transform: {
            position: transform?.position || authored?.position || [0, 0, 0],
            rotation: { type: 'quaternion', value: dragAngleState.currentQuaternion },
            scale: authored?.scale || [1, 1, 1]
          }
        }
      });
      const finalEuler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...dragAngleState.currentQuaternion), 'XYZ');
      syncAngleObservable(adjustAngleAffordance, currentAxisAngle(finalEuler, adjustAngleAffordance));
    }
    setDragAngleState(null);
    useAppStore.getState().setIsDraggingAngleHandle(false);
    useAppStore.getState().clearActivePointerInteraction('angle-handle');
  };

  useEffect(() => {
    if (activePointerInteraction?.kind !== 'surface-paint' || activePointerInteraction.entityId !== entity.id) return;
    const finishPaint = () => useAppStore.getState().clearActivePointerInteraction('surface-paint');
    window.addEventListener('pointerup', finishPaint);
    window.addEventListener('pointercancel', finishPaint);
    window.addEventListener('blur', finishPaint);
    return () => {
      window.removeEventListener('pointerup', finishPaint);
      window.removeEventListener('pointercancel', finishPaint);
      window.removeEventListener('blur', finishPaint);
    };
  }, [activePointerInteraction, entity.id]);

  const authoredQuaternion = entity.transform?.rotation?.type === 'quaternion'
    ? entity.transform.rotation.value
    : undefined;
  useEffect(() => {
    if (!adjustAngleAffordance || !authoredQuaternion || dragAngleState) return;
    const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...authoredQuaternion), 'XYZ');
    syncAngleObservable(adjustAngleAffordance, currentAxisAngle(euler, adjustAngleAffordance));
  }, [adjustAngleAffordance, authoredQuaternion, dragAngleState, syncAngleObservable]);

  useEffect(() => () => {
    const state = useAppStore.getState();
    if (state.activePointerInteraction?.kind === 'angle-handle' && state.activePointerInteraction.entityId === entity.id) {
      state.setIsDraggingAngleHandle(false);
      state.clearActivePointerInteraction('angle-handle');
    }
  }, [entity.id]);


  const visualMeshes: VisualMeshCapability[] = [];
  let frictionMap: any = null;
  
  for (const cap of entity.capabilities) {
    if (cap.type === "visual.mesh") {
      visualMeshes.push(cap);
    } else if (cap.type === "surface.frictionMap") {
      frictionMap = cap;
    } else {
      switch (cap.type) {
        case "physics.rigidBody":
        case "physics.collider":
        case "hasSurface":
        case "hasVelocity":
        case "hasPosition":
        case "supportsCollision":
        case "movable":
        case "hasMass":
        case "paintableFriction":
        case "physics.thruster":
        case "physics.spring":
        case "electromagnetism.charge":
        case "chemistry.molecularBond":
        case "chemistry.ljParticle":
        case "quantum.wavePacket":
        case "relativity.frame":
        case "physics.joint":
        case "logic.rules":
        case "physics.forceField":
        case "visual.trajectoryTrail":
        case "visual.measurementLabel":
        case "visual.divergenceIndicator":
        case "visual.referenceLine":
        case "simulation.causalModel":
        case "visual.graph":
        case "audio.oscillatorBank":
          break;
        default:
          assertNever(cap);
      }
    }
  }

  // Generate DataTexture if friction map data exists
  let dataTexture: THREE.DataTexture | null = null;
  if (frictionMap && frictionMap.data && frictionMap.resolution) {
    const [w, h] = frictionMap.resolution;
    const size = w * h * 4;
    const data = new Uint8Array(size);
    
    for (let i = 0; i < frictionMap.data.length; i++) {
      const val = frictionMap.data[i];
      let r = 200, g = 200, b = 200;
      if (val <= 0.05) {
        // Ice: bright cyan/blue
        r = 0; g = 210; b = 255;
      } else if (val <= 0.3) {
        // Wood: warm light grey/amber
        r = 200; g = 170; b = 130;
      } else {
        // Sandpaper: dark brown/rust
        r = 140; g = 60; b = 20;
      }
      
      data[i * 4] = r;
      data[i * 4 + 1] = g;
      data[i * 4 + 2] = b;
      data[i * 4 + 3] = 255;
    }
    dataTexture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    dataTexture.needsUpdate = true;
  }

  // If document entity has no explicit visual.mesh capability, check for physics.collider / rigidBody
  // to synthesize a fallback visual mesh so physical entities are never invisible on screen.
  if (visualMeshes.length === 0) {
    const colliderCap = entity.capabilities.find((c: any) => c.type === 'physics.collider') as ColliderCapability | undefined;
    const rigidBodyCap = entity.capabilities.find((c: any) => c.type === 'physics.rigidBody') as any;

    if (colliderCap || rigidBodyCap) {
      visualMeshes.push({
        id: `${entity.id}-fallback-visual`,
        type: 'visual.mesh',
        shape: colliderCap?.shape || { type: 'box', sizeMeters: [1, 1, 1] },
        color: rigidBodyCap?.isStatic ? '#64748b' : '#0284c7'
      } as VisualMeshCapability);
    }
  }

  const handleEntityPointerDown = (e: any, cap: VisualMeshCapability) => {
    const store = useAppStore.getState();
    if (!visualMeshBlocksPointer(cap)) return;
    if (transformGizmoClaimsPointer(e)) {
      store.setHoveredEntityId(store.selectedEntityId);
      return;
    }
    if (store.activePointerInteraction?.kind === 'transform-gizmo') {
      return;
    }
    if (store.activePointerInteraction || store.isTransforming) {
      e.stopPropagation();
      return;
    }
    if (interactionMode === 'orbit') return;
    e.stopPropagation();
    if (!isSelectable) {
      store.setHoveredEntityId(null);
      store.setSelectedEntityId(null);
      return;
    }
    store.setSelectedEntityId(entity.id);
    if (interactionMode === 'interact' && handlePointerPaint(e)) {
      store.setActivePointerInteraction({ kind: 'surface-paint', entityId: entity.id });
    }
    handlers.onPointerDown(e);
  };

  const handleEntityPointerOver = (e: any, cap: VisualMeshCapability) => {
    if (!visualMeshBlocksPointer(cap) || interactionMode === 'orbit') return;
    const store = useAppStore.getState();
    if (transformGizmoClaimsPointer(e)) {
      store.setHoveredEntityId(store.selectedEntityId);
      return;
    }
    e.stopPropagation();
    if (!isSelectable) return;
    handlers.onPointerOver();
  };

  const handleEntityPointerOut = (e: any) => {
    const store = useAppStore.getState();
    if (transformGizmoClaimsPointer(e)) {
      store.setHoveredEntityId(store.selectedEntityId);
      return;
    }
    handlers.onPointerOut();
  };

  const hasPaintInteraction = Boolean(entity.affordances?.some(affordance => affordance.type === 'paint-property'));

  return (
    <group ref={meshGroupRef}>
      {visualMeshes.map((cap, visualIndex) => {
        let position: [number, number, number] | undefined = undefined;
        let rotation: [number, number, number, number] | undefined = undefined;

        if (cap.localTransform) {
          position = cap.localTransform.position;
          if (cap.localTransform.rotation && cap.localTransform.rotation.type === "quaternion") {
            rotation = cap.localTransform.rotation.value;
          }
        }

        return (
          <group key={cap.id}>
            {interactionMode === 'interact' && isSelectable && !hasPaintInteraction && (
              <mesh
                position={position}
                quaternion={rotation ? new THREE.Quaternion(...rotation) : undefined}
                scale={1.18}
                userData={{ entityId: entity.id, pointerOccluder: false, selectionProxy: true }}
                onPointerDown={e => handleEntityPointerDown(e, cap)}
                onPointerOver={e => handleEntityPointerOver(e, cap)}
                onPointerOut={handleEntityPointerOut}
              >
                {cap.shape.type === "box" && cap.shape.sizeMeters && <boxGeometry args={cap.shape.sizeMeters} />}
                {cap.shape.type === "sphere" && (cap.shape.radiusMeters || cap.shape.sizeMeters) && (
                  <sphereGeometry args={[cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5)]} />
                )}
                {cap.shape.type === "cylinder" && (
                  <cylinderGeometry args={[
                    cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5),
                    cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5),
                    cap.shape.sizeMeters ? cap.shape.sizeMeters[1] : 1,
                    20
                  ]} />
                )}
                <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
              </mesh>
            )}
            {isSelected && (
              <mesh
                position={position}
                quaternion={rotation ? new THREE.Quaternion(...rotation) : undefined}
                scale={1.075}
                raycast={() => {}}
                renderOrder={5}
              >
                {cap.shape.type === "box" && cap.shape.sizeMeters && <boxGeometry args={cap.shape.sizeMeters} />}
                {cap.shape.type === "sphere" && (cap.shape.radiusMeters || cap.shape.sizeMeters) && (
                  <sphereGeometry args={[cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5)]} />
                )}
                {cap.shape.type === "cylinder" && (
                  <cylinderGeometry args={[
                    cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5),
                    cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5),
                    cap.shape.sizeMeters ? cap.shape.sizeMeters[1] : 1,
                    32
                  ]} />
                )}
                <meshBasicMaterial
                  color="#f8fafc"
                  side={THREE.BackSide}
                  transparent
                  opacity={0.95}
                  depthWrite={false}
                  toneMapped={false}
                />
              </mesh>
            )}
            {isHovered && !isSelected && (
              <mesh
                position={position}
                quaternion={rotation ? new THREE.Quaternion(...rotation) : undefined}
                scale={1.04}
                raycast={() => {}}
                renderOrder={4}
              >
                {cap.shape.type === "box" && cap.shape.sizeMeters && <boxGeometry args={cap.shape.sizeMeters} />}
                {cap.shape.type === "sphere" && (cap.shape.radiusMeters || cap.shape.sizeMeters) && (
                  <sphereGeometry args={[cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5)]} />
                )}
                {cap.shape.type === "cylinder" && (
                  <cylinderGeometry args={[
                    cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5),
                    cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0] / 2 : 0.5),
                    cap.shape.sizeMeters ? cap.shape.sizeMeters[1] : 1,
                    32
                  ]} />
                )}
                <meshBasicMaterial color="#60a5fa" side={THREE.BackSide} transparent opacity={0.78} depthWrite={false} toneMapped={false} />
              </mesh>
            )}
            <mesh 
              position={position} 
              quaternion={rotation ? new THREE.Quaternion(...rotation) : undefined}
              userData={{ entityId: entity.id, pointerOccluder: visualMeshBlocksPointer(cap) }}
              onPointerDown={e => handleEntityPointerDown(e, cap)}
              onPointerMove={(e) => {
                const active = useAppStore.getState().activePointerInteraction;
                if (interactionMode === 'interact' && e.buttons === 1 && (!active || (active.kind === 'surface-paint' && active.entityId === entity.id))) {
                  handlePointerPaint(e);
                }
              }}
              onPointerOver={e => handleEntityPointerOver(e, cap)}
              onPointerOut={handleEntityPointerOut}

            >
              {cap.shape.type === "box" && cap.shape.sizeMeters && <boxGeometry args={cap.shape.sizeMeters} />}
              {cap.shape.type === "sphere" && (cap.shape.radiusMeters || cap.shape.sizeMeters) && (
                <sphereGeometry args={[cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0]/2 : 0.5)]} />
              )}
              {cap.shape.type === "cylinder" && (
                <cylinderGeometry args={[
                  cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0]/2 : 0.5),
                  cap.shape.radiusMeters ?? (cap.shape.sizeMeters ? cap.shape.sizeMeters[0]/2 : 0.5),
                  cap.shape.sizeMeters ? cap.shape.sizeMeters[1] : 1.0,
                  32
                ]} />
              )}
              <meshStandardMaterial 
                color={cap.color || "#ffffff"} 
                emissive={isDragging ? "#38bdf8" : (isSelected ? "#0ea5e9" : "#000000")}
                emissiveIntensity={isDragging ? 0.48 : (isSelected ? 0.16 : 0)}
                map={dataTexture || undefined}
                transparent={cap.opacity !== undefined && cap.opacity < 1}
                opacity={cap.opacity ?? 1}
                wireframe={cap.wireframe ?? false}
              />
            </mesh>

            {visualIndex === 0 && isHovered && !isSelected && (
              <Html
                position={[
                  position?.[0] || 0,
                  (position?.[1] || 0) + (cap.shape.sizeMeters?.[1] || (cap.shape.radiusMeters || 0.5) * 2) / 2 + 0.45,
                  position?.[2] || 0
                ]}
                center
                zIndexRange={[650, 601]}
                style={{ pointerEvents: 'none' }}
              >
                <div className="object-hover-hint">
                  <strong>{entity.name}</strong>
                  <span>{projectionGesture
                    ? 'Click to select · use the visible handle'
                    : isPlaying && isDraggable
                      ? 'Drag to grab · release to throw'
                      : 'Click to select'}</span>
                </div>
              </Html>
            )}

            {interactionMode === 'interact' && adjustAngleAffordance && cap.shape.type === "box" && cap.shape.sizeMeters && (
              <group position={[position?.[0] || 0, (position?.[1] || 0), (position?.[2] || 0) + cap.shape.sizeMeters[2]/2 + 0.5]}>
                <mesh
                  userData={{ entityId: entity.id, pointerOccluder: true }}
                  onPointerDown={handleDragAngleStart}
                  onPointerMove={handleDragAngleMove}
                  onPointerUp={handleDragAngleEnd}
                  onPointerCancel={handleDragAngleEnd}
                  onPointerOver={(event) => {
                    event.stopPropagation();
                    handlers.onPointerOver();
                  }}
                  onPointerOut={handlers.onPointerOut}
                >
                  <sphereGeometry args={[0.22]} />
                  <meshStandardMaterial
                    color={adjustAngleAffordance.feedback.color}
                    emissive={adjustAngleAffordance.feedback.color}
                    emissiveIntensity={dragAngleState ? 0.7 : 0.32}
                  />
                </mesh>
                <mesh raycast={() => {}} rotation={[0, 0, Math.PI / 4]}>
                  <torusGeometry args={[0.36, 0.035, 8, 28, Math.PI * 1.5]} />
                  <meshBasicMaterial color={adjustAngleAffordance.feedback.color} toneMapped={false} />
                </mesh>
                <Html position={[0, 0.68, 0]} center zIndexRange={[680, 651]} style={{ pointerEvents: 'none' }}>
                    <div style={{
                      background: 'rgba(15, 23, 42, 0.95)',
                      color: adjustAngleAffordance.feedback.color,
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 'bold',
                      border: `1px solid ${adjustAngleAffordance.feedback.color}`,
                      whiteSpace: 'nowrap',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                      fontFamily: 'monospace'
                    }}>
                      {dragAngleState
                        ? `${(currentAxisAngle(new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...dragAngleState.currentQuaternion), 'XYZ'), adjustAngleAffordance) * 180 / Math.PI).toFixed(1)}°`
                        : adjustAngleAffordance.feedback.label}
                    </div>
                  </Html>
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
}

function TrajectoryTrailView({
  entityId,
  capability,
  runtime
}: {
  entityId: string;
  capability: VisualTrajectoryTrailCapability;
  runtime: WorldRuntime;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const updateCounter = useRef(0);

  useEffect(() => () => {
    meshRef.current?.geometry.dispose();
  }, []);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    updateCounter.current++;
    const history = runtime.getTrajectoryHistory(entityId, capability.id);
    if (history.length < 2) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;

    const presentationOffsets = (runtime.document.metadata?.presentationLayout as any)?.offsets?.[entityId] as [number, number, number] | undefined;
    const offX = presentationOffsets?.[0] ?? 0;
    const offY = presentationOffsets?.[1] ?? 0;
    const offZ = presentationOffsets?.[2] ?? 0;

    const curve = new THREE.CatmullRomCurve3(
      history.map(point => new THREE.Vector3(point[0] + offX, point[1] + offY, point[2] + offZ))
    );
    const geometry = new THREE.TubeGeometry(curve, Math.min(280, Math.max(24, history.length * 2)), 0.035, 6, false);
    mesh.geometry.dispose();
    mesh.geometry = geometry;
  });

  return (
    <mesh ref={meshRef} visible={false} frustumCulled={false} renderOrder={20}>
      <bufferGeometry />
      <meshBasicMaterial color={capability.color || '#22d3ee'} transparent opacity={0.92} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function ExperimentVariantAnnotations({ runtime }: { runtime: WorldRuntime }) {
  const assemblies = readArticulatedAssemblyMetadata(runtime.document.metadata?.articulatedAssemblies);
  if (runtime.document.metadata?.experimentStrategy !== 'perturbation_comparison' || assemblies.length < 2) return null;
  const perturbationRad = Number(runtime.document.metadata?.perturbationAngleRad ?? 0.01);
  return (
    <>
      {assemblies.map((assembly, index) => (
        <ExperimentVariantLabel
          key={assembly.id}
          runtime={runtime}
          entityId={assembly.anchorEntityId}
          color={assembly.color}
          label={index === 0 ? assembly.name : `${assembly.name} · +${(perturbationRad * 180 / Math.PI).toFixed(2)}°`}
        />
      ))}
    </>
  );
}

function ExperimentVariantLabel({
  runtime,
  entityId,
  color,
  label
}: {
  runtime: WorldRuntime;
  entityId: string;
  color: string;
  label: string;
}) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame(() => {
    const transform = runtime.physics?.getTransform(entityId);
    if (transform && groupRef.current) {
      groupRef.current.position.set(transform.position[0], transform.position[1] + 0.65, transform.position[2]);
    }
  });

  return (
    <group ref={groupRef}>
      <Html center zIndexRange={[650, 601]}>
        <div style={{
          color,
          background: 'rgba(2, 6, 23, 0.88)',
          border: `1px solid ${color}`,
          borderRadius: 999,
          padding: '4px 9px',
          fontSize: 12,
          fontWeight: 800,
          whiteSpace: 'nowrap',
          boxShadow: `0 0 18px ${color}55`,
          pointerEvents: 'none'
        }}>
          {label}
        </div>
      </Html>
    </group>
  );
}

function SpringCableView({
  entityId,
  capability,
  runtime
}: {
  entityId: string;
  capability: SpringCapability;
  runtime: WorldRuntime;
}) {
  const lineRef = useRef<THREE.Line>(null);

  useFrame(() => {
    const line = lineRef.current;
    if (!line) return;
    line.frustumCulled = false;
    const endpoints = projectSpringEndpoints(runtime, entityId, capability);
    if (!endpoints || new THREE.Vector3(...endpoints.start).distanceTo(new THREE.Vector3(...endpoints.end)) < 1e-8) {
      line.visible = false;
      return;
    }

    line.visible = true;
    const positions = new Float32Array([...endpoints.start, ...endpoints.end]);
    line.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    line.geometry.attributes.position.needsUpdate = true;
  });

  return (
    <line ref={lineRef as any}>
      <bufferGeometry />
      <lineBasicMaterial color="#38bdf8" linewidth={3} />
    </line>
  );
}
