import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { WorldRuntime } from '../../core/runtime/WorldRuntime';
import { EntityDefinition, VisualMeshCapability } from '../../core/document/schema';
import { useAppStore } from '../../ui/store';
import * as THREE from 'three';

interface WorldRendererProps {
  runtime: WorldRuntime;
}

export function WorldRenderer({ runtime }: WorldRendererProps) {
  const entities = Object.values(runtime.document.entities);
  const modules = runtime.document.installedModules || [];

  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[10, 10, 5]} intensity={1} />
      
      {entities.map((entity) => (
        <SemanticEntityView key={entity.id} entity={entity} runtime={runtime} />
      ))}
      
      {modules.map((m) => (
        <ModulePresentations key={m.installationId} installation={m} runtime={runtime} />
      ))}
    </>
  );
}

import { ModuleInstallation } from '../../core/document/schema';
import { ModuleRegistry } from '../../core/runtime/WorldRuntime';

function ModulePresentations({ installation, runtime }: { installation: ModuleInstallation, runtime: WorldRuntime }) {
  const def = ModuleRegistry[installation.moduleId];
  if (!def || !def.presentations) return null;

  return (
    <>
      {def.presentations.map(p => {
        if (p.type === '3d-vector-arrow' && p.sourceObservable) {
          let sourceObs = p.sourceObservable;
          for (const [k, v] of Object.entries(installation.bindings)) {
            sourceObs = sourceObs.replace(`{${k}Id}`, v);
          }
          return <VelocityArrow3D key={p.id} sourceObservable={sourceObs} runtime={runtime} />;
        }
        return null;
      })}
    </>
  );
}

function VelocityArrow3D({ sourceObservable, runtime }: { sourceObservable: string, runtime: WorldRuntime }) {
  const arrowRef = useRef<THREE.ArrowHelper>(null);
  
  const entityId = sourceObservable.split('.')[0];

  useFrame(() => {
    if (!arrowRef.current || !runtime.physics) return;
    
    let velocity: [number, number, number] | undefined;
    try {
      velocity = runtime.observables.get(sourceObservable) as [number, number, number];
    } catch(e) {}

    const transform = runtime.physics.getTransform(entityId);

    if (velocity && transform) {
      const dir = new THREE.Vector3(velocity[0], velocity[1], velocity[2]);
      const length = dir.length();
      
      if (length > 0.1) {
        dir.normalize();
        arrowRef.current.setDirection(dir);
        arrowRef.current.setLength(length * 0.2); 
        arrowRef.current.position.set(transform.position[0], transform.position[1], transform.position[2]);
        arrowRef.current.visible = true;
      } else {
        arrowRef.current.visible = false;
      }
    }
  });

  return (
    <arrowHelper ref={arrowRef} args={[new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0), 1, 0xff0000]} />
  );
}

interface SemanticEntityViewProps {
  entity: EntityDefinition;
  runtime: WorldRuntime;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled capability type: ${JSON.stringify(value)}`);
}

function SemanticEntityView({ entity, runtime }: SemanticEntityViewProps) {
  const meshGroupRef = useRef<THREE.Group>(null);
  const activeBrush = useAppStore(state => state.activeBrush);

  useFrame(() => {
    if (!meshGroupRef.current || !runtime.physics) return;

    // We pull the transform from physics directly for synchronized state
    const transform = runtime.physics.getTransform(entity.id);
    if (transform) {
      meshGroupRef.current.position.set(transform.position[0], transform.position[1], transform.position[2]);
      meshGroupRef.current.quaternion.set(transform.rotation[0], transform.rotation[1], transform.rotation[2], transform.rotation[3]);
    } else if (entity.transform?.position) {
      // Fallback to authored transform if no physics (e.g. for purely visual/static objects not in physics adapter)
      meshGroupRef.current.position.set(entity.transform.position[0], entity.transform.position[1], entity.transform.position[2]);
      if (entity.transform.rotation && entity.transform.rotation.type === "quaternion") {
        const q = entity.transform.rotation.value;
        meshGroupRef.current.quaternion.set(q[0], q[1], q[2], q[3]);
      }
    }
  });

  const handlePointerPaint = (e: any) => {
    const isFrictionInstalled = (runtime.document.installedModules || []).some(
      m => m.moduleId === 'interaction.frictionPainting'
    );

    const hasPaintAffordance = entity.affordances?.some(a => a.type === 'paint-property');

    if (isFrictionInstalled && hasPaintAffordance) {
      e.stopPropagation();

      const brush = activeBrush || { friction: 0.8, color: '#885522', label: 'Sandpaper (0.8)' };
      const colliderCap = entity.capabilities.find(c => c.type === 'physics.collider');
      const oldFriction = (colliderCap && colliderCap.type === 'physics.collider') ? (colliderCap.friction ?? 0.05) : 0.05;

      runtime.dispatchCommand({
        type: 'interaction.commit',
        interactionId: 'friction-painter',
        targetEntityId: entity.id,
        reads: [],
        writes: [`${entity.id}.surface.frictionMap`],
        result: {
          property: 'friction',
          value: brush.friction,
          previousValue: oldFriction,
          color: brush.color
        }
      });
    }
  };

  const visualMeshes: VisualMeshCapability[] = [];
  
  for (const cap of entity.capabilities) {
    if (cap.type === "visual.mesh") {
      visualMeshes.push(cap);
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
        case "surface.frictionMap":
          break;
        default:
          assertNever(cap);
      }
    }
  }

  if (visualMeshes.length === 0) {
    return <group ref={meshGroupRef} />; // still return group for empty transforms or child elements
  }

  return (
    <group ref={meshGroupRef}>
      {visualMeshes.map(cap => {
        let position: [number, number, number] | undefined = undefined;
        let rotation: [number, number, number, number] | undefined = undefined;

        if (cap.localTransform) {
          position = cap.localTransform.position;
          if (cap.localTransform.rotation && cap.localTransform.rotation.type === "quaternion") {
            rotation = cap.localTransform.rotation.value;
          }
        }

        return (
          <mesh 
            key={cap.id} 
            position={position} 
            quaternion={rotation ? new THREE.Quaternion(...rotation) : undefined}
            onPointerDown={(e) => {
              handlePointerPaint(e);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) {
                handlePointerPaint(e);
              }
            }}
          >
            {cap.shape.type === "box" && cap.shape.sizeMeters && <boxGeometry args={cap.shape.sizeMeters} />}
            {cap.shape.type === "sphere" && cap.shape.radiusMeters && <sphereGeometry args={[cap.shape.radiusMeters]} />}
            <meshStandardMaterial color={cap.color || "#ffffff"} />
          </mesh>
        );
      })}
    </group>
  );
}
