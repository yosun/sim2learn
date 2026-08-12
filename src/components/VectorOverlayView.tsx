import { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import {
  areDescriptorsEqual,
  calculateVectorScaling,
  extractVectorDescriptors,
  VectorDescriptor3D
} from './VectorOverlayRenderer';

export function SingleVectorArrow({ descriptor }: { descriptor: VectorDescriptor3D }) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame(() => {
    if (!groupRef.current) return;

    if (!descriptor.visible || descriptor.rawMagnitude < 0.01) {
      groupRef.current.visible = false;
      return;
    }

    groupRef.current.visible = true;
    if (groupRef.current.position) {
      groupRef.current.position.copy(descriptor.origin);
    }
    if (groupRef.current.quaternion) {
      const up = new THREE.Vector3(0, 1, 0);
      const quaternion = new THREE.Quaternion().setFromUnitVectors(up, descriptor.direction).normalize();
      groupRef.current.quaternion.copy(quaternion);
    }
  });

  if (!descriptor.visible || descriptor.rawMagnitude < 0.01) return null;
  const scaling = calculateVectorScaling(descriptor.rawMagnitude);

  return (
    <group ref={groupRef} data-testid={`vector-arrow-${descriptor.id}`}>
      <mesh position={[0, scaling.shaftLength / 2, 0]}>
        <cylinderGeometry args={[scaling.shaftRadius, scaling.shaftRadius, scaling.shaftLength, 12]} />
        <meshStandardMaterial color={descriptor.color} emissive={descriptor.color} emissiveIntensity={0.4} />
      </mesh>
      <mesh position={[0, scaling.shaftLength + scaling.headLength / 2, 0]}>
        <coneGeometry args={[scaling.headRadius, scaling.headLength, 12]} />
        <meshStandardMaterial color={descriptor.color} emissive={descriptor.color} emissiveIntensity={0.6} />
      </mesh>
    </group>
  );
}

export function VectorOverlayRenderer({ runtime }: { runtime: WorldRuntime }) {
  const showVectors = useAppStore(state => state.showVectors);
  const [descriptors, setDescriptors] = useState<VectorDescriptor3D[]>([]);
  const prevDescriptorsRef = useRef<VectorDescriptor3D[]>([]);

  useFrame(() => {
    if (!showVectors) {
      if (prevDescriptorsRef.current.length > 0) {
        prevDescriptorsRef.current = [];
        setDescriptors([]);
      }
      return;
    }
    const current = extractVectorDescriptors(runtime);
    if (!areDescriptorsEqual(prevDescriptorsRef.current, current)) {
      prevDescriptorsRef.current = current;
      setDescriptors(current);
    }
  });

  if (!showVectors) return null;

  return (
    <group name="vector-overlay-root" data-testid="vector-overlay-container">
      {descriptors.map(descriptor => (
        <SingleVectorArrow key={descriptor.id} descriptor={descriptor} />
      ))}
    </group>
  );
}
