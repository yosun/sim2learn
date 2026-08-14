import * as THREE from 'three';
import { SpringCapability } from '../../core/document/schema';
import { WorldRuntime } from '../../core/runtime/WorldRuntime';
import { RuntimeTransform } from '../physics/PhysicsAdapter';

export type SpringEndpointProjection = Readonly<{
  start: [number, number, number];
  end: [number, number, number];
}>;

function readTransform(runtime: WorldRuntime, entityId: string): RuntimeTransform | undefined {
  const runtimeTransform = runtime.physics?.getTransform(entityId);
  if (runtimeTransform) return runtimeTransform;

  const entity = runtime.document.entities[entityId];
  const position = entity?.transform?.position;
  if (!entity || !position) return undefined;
  const rotation = entity.transform?.rotation?.type === 'quaternion'
    ? entity.transform.rotation.value
    : [0, 0, 0, 1] as [number, number, number, number];

  return { position, rotation };
}

function localPointToWorld(
  transform: RuntimeTransform,
  localPoint?: [number, number, number]
): [number, number, number] {
  if (!localPoint) return [...transform.position];

  const offset = new THREE.Vector3(...localPoint).applyQuaternion(
    new THREE.Quaternion(...transform.rotation).normalize()
  );
  return [
    transform.position[0] + offset.x,
    transform.position[1] + offset.y,
    transform.position[2] + offset.z
  ];
}

/**
 * Projects the exact spring endpoints used by the physics adapter into world
 * coordinates. Connector presentation must remain independent of the source
 * entity's render group, otherwise its rotation/scale is applied twice.
 */
export function projectSpringEndpoints(
  runtime: WorldRuntime,
  sourceEntityId: string,
  spring: SpringCapability
): SpringEndpointProjection | undefined {
  const sourceTransform = readTransform(runtime, sourceEntityId);
  if (!sourceTransform) return undefined;

  const sourceAnchor = spring.connectedAnchorPoint ?? spring.localTransform?.position;
  const start = localPointToWorld(sourceTransform, sourceAnchor);

  if (spring.targetEntityId) {
    if (spring.targetEntityId === sourceEntityId) return undefined;
    const targetTransform = readTransform(runtime, spring.targetEntityId);
    if (!targetTransform) return undefined;
    return {
      start,
      end: localPointToWorld(targetTransform, spring.targetAnchorPoint)
    };
  }

  if (spring.targetPoint) {
    return { start, end: [...spring.targetPoint] };
  }

  return undefined;
}
