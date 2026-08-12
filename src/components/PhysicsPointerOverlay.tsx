import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WorldRuntime } from '../core/runtime/WorldRuntime';

export function PhysicsPointerInteraction({ runtime }: { runtime: WorldRuntime }) {
  const lineObject = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 4 });
    const line = new THREE.Line(geometry, material);
    line.visible = false;
    return line;
  }, []);

  useFrame(() => {
    if (!runtime.physics) return;

    for (const entity of Object.values(runtime.document.entities)) {
      const target = runtime.physics.getMouseDragTarget?.(entity.id);
      const transform = runtime.physics.getTransform(entity.id);
      if (!target || !transform) continue;

      const positions = new Float32Array([
        transform.position[0], transform.position[1], transform.position[2],
        target[0], target[1], target[2]
      ]);
      lineObject.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      lineObject.geometry.attributes.position.needsUpdate = true;
      lineObject.visible = true;
      return;
    }

    lineObject.visible = false;
  });

  return <primitive object={lineObject} />;
}
