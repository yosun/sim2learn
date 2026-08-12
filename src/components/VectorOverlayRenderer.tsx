import { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { z } from 'zod';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { EntityDefinition } from '../core/document/schema';

// Canonical Zod Schemas for Vector Overlay Configuration (Invariant 6)
export const VectorCategorySchema = z.enum([
  'velocity',
  'applied_force',
  'spring_force',
  'tension_force',
  'gravity_force'
]);
export type VectorCategory = z.infer<typeof VectorCategorySchema>;

export const VectorOverlayConfigSchema = z.object({
  entityId: z.string(),
  vectorType: VectorCategorySchema,
  sourceObservable: z.string(),
  color: z.string(),
  scaleFactor: z.number().default(0.2),
  epsilonThreshold: z.number().default(0.01)
});
export type VectorOverlayConfig = z.infer<typeof VectorOverlayConfigSchema>;

export const CategoryColorMap: Record<VectorCategory, string> = {
  velocity: '#00f0ff',       // Cyan / Electric Blue
  applied_force: '#ff4500',  // Orange-Red (Thrusters / Actuators)
  spring_force: '#32cd32',   // Lime Green (Hooke's Law)
  tension_force: '#ff00ff',  // Magenta (Cable / Constraint)
  gravity_force: '#ffd700'   // Gold / Amber (Weight force)
};

export interface VectorDescriptor3D {
  id: string;
  entityId: string;
  category: VectorCategory;
  origin: THREE.Vector3;
  direction: THREE.Vector3; // Normalized unit vector
  rawMagnitude: number;
  displayLength: number;
  unit: 'm/s' | 'N';
  color: string;
  label?: string;
  visible: boolean;
}

export function computeDisplayLength(magnitude: number): number {
  if (!Number.isFinite(magnitude) || magnitude <= 0) return 0;
  if (magnitude < 1e-4) return 0.4;
  const len = 0.4 + 0.5 * Math.log(1 + magnitude);
  return Math.min(3.5, Math.max(0.4, len));
}

export function calculateVectorScaling(magnitude: number) {
  if (!Number.isFinite(magnitude) || magnitude <= 0) {
    return { visible: false, displayLength: 0, headLength: 0, headRadius: 0, shaftLength: 0, shaftRadius: 0 };
  }
  const epsilon = 0.01;
  const displayLength = computeDisplayLength(magnitude);
  if (magnitude < epsilon) {
    return { visible: false, displayLength, headLength: 0.15, headRadius: 0.08, shaftLength: 0.25, shaftRadius: 0.02 };
  }

  const headLength = Math.max(0.15, Math.min(0.45, 0.25 * displayLength));
  const headRadius = Math.max(0.08, Math.min(0.25, 0.10 * displayLength));
  const shaftLength = Math.max(0.01, displayLength - headLength);
  const shaftRadius = Math.max(0.02, Math.min(0.08, 0.03 * displayLength));

  return {
    visible: true,
    displayLength,
    headLength,
    headRadius,
    shaftLength,
    shaftRadius
  };
}

export function extractVectorDescriptors(runtime: WorldRuntime): VectorDescriptor3D[] {
  const descriptors: VectorDescriptor3D[] = [];

  if (!runtime || !runtime.document || !runtime.document.entities) {
    return descriptors;
  }

  const entities = (Array.isArray(runtime.document.entities)
    ? runtime.document.entities
    : Object.values(runtime.document.entities)) as EntityDefinition[];

  const entitiesRecord = Array.isArray(runtime.document.entities)
    ? Object.fromEntries(runtime.document.entities.map((e: any) => [e.id, e]))
    : (runtime.document.entities as Record<string, EntityDefinition>);

  const installedModules = runtime.document.installedModules || [];

  // Get gravity acceleration vector from core.gravity module if installed
  let gravityAccel = new THREE.Vector3(0, -9.81, 0);
  const gravityModule = installedModules.find(m => m.moduleId === 'core.gravity');
  const hasGravityModule = gravityModule !== undefined;
  if (gravityModule && gravityModule.configuration?.gravity) {
    const g = gravityModule.configuration.gravity as [number, number, number];
    gravityAccel.set(g[0], g[1], g[2]);
  }

  for (const entity of entities) {
    const entityId = entity.id;

    // Invariant 7: Position and Quaternion rotation normalized
    let position = new THREE.Vector3(0, 0, 0);
    let rotationQuat = new THREE.Quaternion(0, 0, 0, 1);

    if (runtime.physics) {
      const transform = runtime.physics.getTransform(entityId);
      if (transform) {
        position.set(transform.position[0], transform.position[1], transform.position[2]);
        rotationQuat.set(transform.rotation[0], transform.rotation[1], transform.rotation[2], transform.rotation[3]).normalize();
      }
    } else if (entity.transform?.position) {
      position.set(entity.transform.position[0], entity.transform.position[1], entity.transform.position[2]);
      if (entity.transform.rotation && entity.transform.rotation.type === 'quaternion') {
        const q = entity.transform.rotation.value;
        rotationQuat.set(q[0], q[1], q[2], q[3]).normalize();
      }
    }

    // 1. Velocity Vectors (Cyan)
    let velocityVal: [number, number, number] | undefined;
    if (runtime.physics) {
      velocityVal = runtime.physics.getVelocity(entityId);
    }
    if (!velocityVal) {
      try {
        const obsVal = runtime.observables.get(`${entityId}.velocity`);
        if (Array.isArray(obsVal) && obsVal.length === 3) {
          velocityVal = obsVal as [number, number, number];
        }
      } catch (_err) {}
    }

    const isVelocityLensInstalled = installedModules.some(m =>
      m.moduleId === 'lens.velocityVector' &&
      (m.bindings?.target === entityId || Object.values(m.bindings || {}).includes(entityId))
    );
    const hasVelocityCap = entity.capabilities?.some((c: any) => c.type === 'hasVelocity' || c.type === 'physics.rigidBody');

    if (velocityVal && (isVelocityLensInstalled || hasVelocityCap)) {
      const velVec = new THREE.Vector3(velocityVal[0], velocityVal[1], velocityVal[2]);
      const speed = velVec.length();
      const visible = speed >= 0.01;
      const dir = speed >= 0.01 ? velVec.clone().normalize() : new THREE.Vector3(0, 1, 0);
      const displayLen = computeDisplayLength(speed);

      if (visible) {
        descriptors.push({
          id: `${entityId}-velocity-vec`,
          entityId,
          category: 'velocity',
          origin: position.clone(),
          direction: dir,
          rawMagnitude: speed,
          displayLength: displayLen,
          unit: 'm/s',
          color: CategoryColorMap.velocity,
          label: `v = ${speed.toFixed(2)} m/s`,
          visible
        });
      }
    }

    // 2. Gravity Force Vector (Gold)
    const isDynamicRigidBody = entity.capabilities?.some((c: any) => c.type === 'physics.rigidBody' && !c.isStatic);
    if (hasGravityModule && isDynamicRigidBody) {
      let mass = 1.0;
      try {
        const obsMass = runtime.observables.get(`${entityId}.mass`);
        if (typeof obsMass === 'number' && Number.isFinite(obsMass)) {
          mass = obsMass;
        }
      } catch (_err) {}

      const gravityMag = mass * gravityAccel.length();
      const visible = gravityMag >= 0.01;
      const dir = gravityAccel.length() > 0 ? gravityAccel.clone().normalize() : new THREE.Vector3(0, -1, 0);
      const displayLen = computeDisplayLength(gravityMag);

      if (visible) {
        descriptors.push({
          id: `${entityId}-gravity-vec`,
          entityId,
          category: 'gravity_force',
          origin: position.clone(),
          direction: dir,
          rawMagnitude: gravityMag,
          displayLength: displayLen,
          unit: 'N',
          color: CategoryColorMap.gravity_force,
          label: `Fg = ${gravityMag.toFixed(2)} N`,
          visible
        });
      }
    }

    // 3. Thruster / Applied Force Capabilities & Observables (Orange-Red)
    let appliedForce: [number, number, number] | undefined;
    try {
      appliedForce = runtime.observables.get(`${entityId}.appliedForce`) as [number, number, number];
    } catch (_err) {}

    if (appliedForce) {
      const forceVec = new THREE.Vector3(appliedForce[0], appliedForce[1], appliedForce[2]);
      const magForce = forceVec.length();
      if (magForce >= 0.01) {
        descriptors.push({
          id: `${entityId}-applied-force-vec`,
          entityId,
          category: 'applied_force',
          origin: position.clone(),
          direction: forceVec.clone().normalize(),
          rawMagnitude: magForce,
          displayLength: computeDisplayLength(magForce),
          unit: 'N',
          color: CategoryColorMap.applied_force,
          label: `Fthrust = ${magForce.toFixed(2)} N`,
          visible: true
        });
      }
    }

    // Check entity capabilities for physics.thruster or appliedForce
    for (const cap of entity.capabilities as any[]) {
      if (cap.type === 'physics.thruster' || cap.type === 'appliedForce' || cap.type === 'thruster') {
        const localPos = cap.localOffset ? new THREE.Vector3(...(cap.localOffset as [number, number, number])) : new THREE.Vector3(0, 0, 0);
        const worldOrigin = position.clone().add(localPos.clone().applyQuaternion(rotationQuat));

        const localDir = cap.localDirection ? new THREE.Vector3(...(cap.localDirection as [number, number, number])) : new THREE.Vector3(0, 0, 1);
        const worldDir = localDir.clone().applyQuaternion(rotationQuat).normalize();

        const forceMag = cap.forceNewtons ?? cap.magnitude ?? 0;
        if (forceMag >= 0.01) {
          descriptors.push({
            id: `${entityId}-thruster-${cap.id || '1'}`,
            entityId,
            category: 'applied_force',
            origin: worldOrigin,
            direction: worldDir,
            rawMagnitude: forceMag,
            displayLength: computeDisplayLength(forceMag),
            unit: 'N',
            color: CategoryColorMap.applied_force,
            label: `Fthrust = ${forceMag.toFixed(2)} N`,
            visible: true
          });
        }
      } else if (cap.type === 'physics.spring' || cap.type === 'spring') {
        const targetBodyId = cap.targetEntityId || cap.targetBody;
        if (targetBodyId && entitiesRecord[targetBodyId]) {
          let targetPos = new THREE.Vector3(0, 0, 0);
          if (runtime.physics) {
            const targetT = runtime.physics.getTransform(targetBodyId);
            if (targetT) targetPos.set(targetT.position[0], targetT.position[1], targetT.position[2]);
          } else {
            const targetEntity = entitiesRecord[targetBodyId];
            if (targetEntity?.transform?.position) {
              targetPos.set(targetEntity.transform.position[0], targetEntity.transform.position[1], targetEntity.transform.position[2]);
            }
          }

          const displacement = targetPos.clone().sub(position);
          const currentLength = displacement.length();
          const restLength = cap.restLengthMeters ?? cap.restLength ?? 1.0;
          const k = cap.stiffness ?? cap.springConstant ?? 100;
          const deltaX = currentLength - restLength;
          const forceMag = Math.abs(k * deltaX);

          if (forceMag >= 0.01 && currentLength >= 0.01) {
            descriptors.push({
              id: `${entityId}-spring-${targetBodyId}`,
              entityId,
              category: 'spring_force',
              origin: position.clone(),
              direction: displacement.clone().normalize(),
              rawMagnitude: forceMag,
              displayLength: computeDisplayLength(forceMag),
              unit: 'N',
              color: CategoryColorMap.spring_force,
              label: `Fspring = ${forceMag.toFixed(2)} N`,
              visible: true
            });
          }
        }
      }
    }

    // 4. Spring Force Vectors from Observables (Lime)
    let springForce: [number, number, number] | undefined;
    try {
      springForce = runtime.observables.get(`${entityId}.springForce`) as [number, number, number];
    } catch (_err) {}

    if (springForce) {
      const springVec = new THREE.Vector3(springForce[0], springForce[1], springForce[2]);
      const magSpring = springVec.length();
      if (magSpring >= 0.01) {
        descriptors.push({
          id: `${entityId}-spring-force-vec`,
          entityId,
          category: 'spring_force',
          origin: position.clone(),
          direction: springVec.clone().normalize(),
          rawMagnitude: magSpring,
          displayLength: computeDisplayLength(magSpring),
          unit: 'N',
          color: CategoryColorMap.spring_force,
          label: `Fspring = ${magSpring.toFixed(2)} N`,
          visible: true
        });
      }
    }

    // 5. Tension Force Vectors from Observables (Magenta)
    let tensionForce: [number, number, number] | undefined;
    try {
      tensionForce = runtime.observables.get(`${entityId}.tensionForce`) as [number, number, number];
    } catch (_err) {}

    if (tensionForce) {
      const tensionVec = new THREE.Vector3(tensionForce[0], tensionForce[1], tensionForce[2]);
      const magTension = tensionVec.length();
      if (magTension >= 0.01) {
        descriptors.push({
          id: `${entityId}-tension-force-vec`,
          entityId,
          category: 'tension_force',
          origin: position.clone(),
          direction: tensionVec.clone().normalize(),
          rawMagnitude: magTension,
          displayLength: computeDisplayLength(magTension),
          unit: 'N',
          color: CategoryColorMap.tension_force,
          label: `Ftension = ${magTension.toFixed(2)} N`,
          visible: true
        });
      }
    }
  }

  return descriptors;
}

export function computeVectorDescriptors(runtime: WorldRuntime): VectorDescriptor3D[] {
  return extractVectorDescriptors(runtime);
}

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
      const quat = new THREE.Quaternion().setFromUnitVectors(up, descriptor.direction).normalize();
      groupRef.current.quaternion.copy(quat);
    }
  });

  if (!descriptor.visible || descriptor.rawMagnitude < 0.01) {
    return null;
  }

  const scaling = calculateVectorScaling(descriptor.rawMagnitude);

  return (
    <group ref={groupRef} data-testid={`vector-arrow-${descriptor.id}`}>
      {/* Cylinder shaft starting at origin (y=0) up to y=shaftLength */}
      <mesh position={[0, scaling.shaftLength / 2, 0]}>
        <cylinderGeometry args={[scaling.shaftRadius, scaling.shaftRadius, scaling.shaftLength, 12]} />
        <meshStandardMaterial color={descriptor.color} emissive={descriptor.color} emissiveIntensity={0.4} />
      </mesh>
      {/* Cone head starting at y=shaftLength up to y=shaftLength + headLength */}
      <mesh position={[0, scaling.shaftLength + scaling.headLength / 2, 0]}>
        <coneGeometry args={[scaling.headRadius, scaling.headLength, 12]} />
        <meshStandardMaterial color={descriptor.color} emissive={descriptor.color} emissiveIntensity={0.6} />
      </mesh>
    </group>
  );
}

export function areDescriptorsEqual(prev: VectorDescriptor3D[], next: VectorDescriptor3D[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;

  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];

    if (
      a.id !== b.id ||
      a.entityId !== b.entityId ||
      a.category !== b.category ||
      a.visible !== b.visible ||
      a.unit !== b.unit ||
      a.color !== b.color ||
      a.label !== b.label ||
      Math.abs(a.rawMagnitude - b.rawMagnitude) > 1e-5 ||
      Math.abs(a.displayLength - b.displayLength) > 1e-5 ||
      Math.abs(a.origin.x - b.origin.x) > 1e-5 ||
      Math.abs(a.origin.y - b.origin.y) > 1e-5 ||
      Math.abs(a.origin.z - b.origin.z) > 1e-5 ||
      Math.abs(a.direction.x - b.direction.x) > 1e-5 ||
      Math.abs(a.direction.y - b.direction.y) > 1e-5 ||
      Math.abs(a.direction.z - b.direction.z) > 1e-5
    ) {
      return false;
    }
  }

  return true;
}

import { useAppStore } from '../ui/store';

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
      {descriptors.map(desc => (
        <SingleVectorArrow key={desc.id} descriptor={desc} />
      ))}
    </group>
  );
}

