// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import * as THREE from 'three';

// Mock @react-three/fiber useFrame so callbacks execute post-mount like R3F frame loop
vi.mock('@react-three/fiber', () => {
  return {
    useFrame: (callback: any) => {
      React.useEffect(() => {
        callback({ clock: { elapsedTime: 0 } });
      });
    }
  };
});

import {
  computeDisplayLength,
  calculateVectorScaling,
  extractVectorDescriptors,
  VectorDescriptor3D
} from '../components/VectorOverlayRenderer';
import { SingleVectorArrow, VectorOverlayRenderer } from '../components/VectorOverlayView';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { CanonicalWorldDocument } from '../core/document/schema';

function createMockRuntime(docOverrides: Partial<CanonicalWorldDocument> = {}): WorldRuntime {
  const baseDoc: CanonicalWorldDocument = {
    schemaVersion: "0.2.0",
    id: "world-adversarial-vector",
    version: 1,
    name: "Adversarial Vector Test World",
    entities: {
      "entity-1": {
        id: "entity-1",
        name: "Entity 1",
        capabilities: [
          { id: "cap-1", type: "physics.rigidBody", isStatic: false } as any,
          { id: "cap-2", type: "hasVelocity" } as any
        ],
        transform: {
          position: [0, 1, 0],
          rotation: { type: "quaternion", value: [0, 0, 0, 1] }
        }
      }
    },
    installedModules: [
      { installationId: "inst-1", moduleId: "lens.velocityVector", moduleVersion: "1.0.0", bindings: { target: "entity-1" }, installedAtRevision: 1, owns: { observables: [], presentations: [], interactions: [], challenges: [] } }
    ]
  };

  const doc = { ...baseDoc, ...docOverrides };
  return new WorldRuntime(doc);
}

describe('M2 Adversarial Stress Test Suite: 3D Vector Overlay Component', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ==========================================
  // SECTION 1: EXTREME VECTOR MAGNITUDES & SCALING MATH
  // ==========================================

  describe('1. Extreme Vector Magnitudes & Scaling Math (0.0, 1e-8, 1.0, 1000.0, 1e9, NaN, Infinity)', () => {
    it('handles magnitude 0.0 correctly (returns 0 display length, visible: false)', () => {
      const len = computeDisplayLength(0.0);
      expect(len).toBe(0);

      const scaling = calculateVectorScaling(0.0);
      expect(scaling.visible).toBe(false);
      expect(scaling.displayLength).toBe(0);
      expect(scaling.shaftLength).toBe(0);
      expect(scaling.headLength).toBe(0);
    });

    it('handles tiny magnitude 1e-8 correctly (clamped to min display length 0.4m, visible: false)', () => {
      const len = computeDisplayLength(1e-8);
      expect(len).toBe(0.4);
      expect(len).toBeGreaterThanOrEqual(0.4);
      expect(len).toBeLessThanOrEqual(3.5);

      const scaling = calculateVectorScaling(1e-8);
      expect(scaling.visible).toBe(false);
      expect(scaling.displayLength).toBe(0.4);
    });

    it('handles standard magnitude 1.0 correctly (within [0.4m, 3.5m], visible: true)', () => {
      const len = computeDisplayLength(1.0);
      const expectedLen = 0.4 + 0.5 * Math.log(2);
      expect(len).toBeCloseTo(expectedLen, 5);
      expect(len).toBeGreaterThan(0.4);
      expect(len).toBeLessThan(3.5);

      const scaling = calculateVectorScaling(1.0);
      expect(scaling.visible).toBe(true);
      expect(scaling.displayLength).toBeCloseTo(expectedLen, 5);
      expect(scaling.shaftLength + scaling.headLength).toBeCloseTo(scaling.displayLength, 5);
    });

    it('handles large magnitude 1000.0 correctly (clamped to max display length 3.5m, visible: true)', () => {
      const len = computeDisplayLength(1000.0);
      expect(len).toBe(3.5);
      expect(len).toBeLessThanOrEqual(3.5);

      const scaling = calculateVectorScaling(1000.0);
      expect(scaling.visible).toBe(true);
      expect(scaling.displayLength).toBe(3.5);
      expect(scaling.shaftLength + scaling.headLength).toBeCloseTo(3.5, 5);
    });

    it('handles extreme magnitude 1e9 correctly (clamped to max display length 3.5m, visible: true)', () => {
      const len = computeDisplayLength(1e9);
      expect(len).toBe(3.5);

      const scaling = calculateVectorScaling(1e9);
      expect(scaling.visible).toBe(true);
      expect(scaling.displayLength).toBe(3.5);
      expect(scaling.shaftLength + scaling.headLength).toBeCloseTo(3.5, 5);
    });

    it('handles Infinity magnitude correctly (returns length 0, visible: false)', () => {
      const len = computeDisplayLength(Infinity);
      expect(len).toBe(0);
      expect(Number.isFinite(len)).toBe(true);

      const scaling = calculateVectorScaling(Infinity);
      expect(scaling.visible).toBe(false);
      expect(scaling.displayLength).toBe(0);
      expect(scaling.shaftLength).toBe(0);
      expect(scaling.headLength).toBe(0);
    });

    it('evaluates NaN magnitude edge case behavior in computeDisplayLength and calculateVectorScaling', () => {
      const len = computeDisplayLength(NaN);
      const scaling = calculateVectorScaling(NaN);

      expect(len).toBe(0);
      expect(scaling.visible).toBe(false);
      expect(scaling.displayLength).toBe(0);
      expect(scaling.shaftLength).toBe(0);
      expect(scaling.headLength).toBe(0);
    });

    it('verifies display length bounds across a continuous sweep of valid magnitudes', () => {
      const testMagnitudes = [
        0, 1e-10, 1e-6, 1e-4, 0.001, 0.01, 0.1, 0.5, 1.0, 2.0, 5.0, 10.0,
        50.0, 100.0, 500.0, 1000.0, 10000.0, 1e6, 1e9, 1e12, Infinity
      ];

      for (const mag of testMagnitudes) {
        const len = computeDisplayLength(mag);
        const scaling = calculateVectorScaling(mag);
        if (mag > 0 && Number.isFinite(mag)) {
          expect(len).toBeGreaterThanOrEqual(0.4);
          expect(len).toBeLessThanOrEqual(3.5);
          if (scaling.visible) {
            expect(scaling.displayLength).toBeGreaterThanOrEqual(0.4);
            expect(scaling.displayLength).toBeLessThanOrEqual(3.5);
            expect(scaling.headLength).toBeGreaterThan(0);
            expect(scaling.shaftLength).toBeGreaterThan(0);
          }
        } else {
          expect(len).toBe(0);
          expect(scaling.visible).toBe(false);
          expect(scaling.displayLength).toBe(0);
        }
      }
    });
  });

  // ==========================================
  // SECTION 2: QUATERNIONS, ZERO VECTORS & DIRECTION CALCULATIONS
  // ==========================================

  describe('2. Quaternions, Zero Vectors & Direction Calculations', () => {
    it('handles non-unit (unnormalized) quaternions in entity transforms gracefully', () => {
      const runtime = createMockRuntime({
        entities: {
          "unnorm-entity": {
            id: "unnorm-entity",
            name: "Unnormalized Quaternion Entity",
            capabilities: [
              { id: "c1", type: "hasVelocity" } as any
            ],
            transform: {
              position: [1, 2, 3],
              // Non-unit quaternion: magnitude is sqrt(0^2 + 3^2 + 0^2 + 4^2) = 5
              rotation: { type: "quaternion", value: [0, 3, 0, 4] }
            }
          }
        },
        installedModules: [
          { installationId: "inst-2", moduleId: "lens.velocityVector", moduleVersion: "1.0.0", bindings: { target: "unnorm-entity" }, installedAtRevision: 1, owns: { observables: [], presentations: [], interactions: [], challenges: [] } }
        ]
      });

      runtime.setPhysicsAdapter({
        async initialize() {},
        reconcile() {},
        step() {},
        getTransform() { return { position: [1, 2, 3], rotation: [0, 3, 0, 4] }; },
        getVelocity() { return [5, 0, 0]; },
        getPhysicsState() { return { position: [1, 2, 3], rotation: [0, 3, 0, 4], linearVelocity: [5, 0, 0], angularVelocity: [0, 0, 0] }; },
        setPhysicsState() {},
        resetForces() {},
        applyCommand() {},
        reset() {},
        dispose() {}
      });

      const descriptors = extractVectorDescriptors(runtime);
      expect(descriptors.length).toBe(1);
      const desc = descriptors[0];
      expect(desc.entityId).toBe("unnorm-entity");
      expect(Number.isFinite(desc.origin.x)).toBe(true);
      expect(Number.isFinite(desc.origin.y)).toBe(true);
      expect(Number.isFinite(desc.origin.z)).toBe(true);
      expect(Number.isFinite(desc.direction.x)).toBe(true);
    });

    it('evaluates zero quaternion [0, 0, 0, 0] in entity thruster capability transform', () => {
      const runtime = createMockRuntime({
        entities: {
          "zero-quat-entity": {
            id: "zero-quat-entity",
            name: "Zero Quaternion Entity",
            capabilities: [
              { id: "c1", type: "physics.thruster", localOffset: [0, 0, 1], localDirection: [0, 0, 1], forceNewtons: 10 } as any
            ],
            transform: {
              position: [0, 0, 0],
              rotation: { type: "quaternion", value: [0, 0, 0, 0] }
            }
          }
        }
      });

      const descriptors = extractVectorDescriptors(runtime);
      expect(descriptors).toBeDefined();
      if (descriptors.length > 0) {
        const desc = descriptors[0];
        // [0,0,0,0].normalize() in Three.js produces Quaternion(0,0,0,1) identity
        expect(Number.isFinite(desc.origin.x)).toBe(true);
        expect(Number.isFinite(desc.direction.z)).toBe(true);
      }
    });

    it('handles zero velocity and zero magnitude forces by excluding or hiding them', () => {
      const runtime = createMockRuntime();
      runtime.setPhysicsAdapter({
        async initialize() {},
        reconcile() {},
        step() {},
        getTransform() { return { position: [0, 0, 0], rotation: [0, 0, 0, 1] }; },
        getVelocity() { return [0, 0, 0]; }, // Zero velocity
        getPhysicsState() { return { position: [0, 0, 0], rotation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] }; },
        setPhysicsState() {},
        resetForces() {},
        applyCommand() {},
        reset() {},
        dispose() {}
      });

      const descriptors = extractVectorDescriptors(runtime);
      const velDesc = descriptors.find(d => d.category === 'velocity');
      expect(velDesc).toBeUndefined();
    });

    it('handles collinear direction vectors (parallel to default UP vector [0, 1, 0])', () => {
      const up = new THREE.Vector3(0, 1, 0);
      const parallelDir = new THREE.Vector3(0, 1, 0);

      const quat = new THREE.Quaternion().setFromUnitVectors(up, parallelDir).normalize();

      expect(Number.isFinite(quat.x)).toBe(true);
      expect(Number.isFinite(quat.y)).toBe(true);
      expect(Number.isFinite(quat.z)).toBe(true);
      expect(Number.isFinite(quat.w)).toBe(true);
      expect(quat.w).toBeCloseTo(1.0, 5); // Identity quaternion
    });

    it('handles anti-collinear direction vectors (anti-parallel to default UP vector [0, -1, 0])', () => {
      const up = new THREE.Vector3(0, 1, 0);
      const antiParallelDir = new THREE.Vector3(0, -1, 0);

      const quat = new THREE.Quaternion().setFromUnitVectors(up, antiParallelDir).normalize();

      expect(Number.isFinite(quat.x)).toBe(true);
      expect(Number.isFinite(quat.y)).toBe(true);
      expect(Number.isFinite(quat.z)).toBe(true);
      expect(Number.isFinite(quat.w)).toBe(true);

      const rotated = up.clone().applyQuaternion(quat);
      expect(rotated.x).toBeCloseTo(0, 5);
      expect(rotated.y).toBeCloseTo(-1, 5);
      expect(rotated.z).toBeCloseTo(0, 5);
    });

    it('handles arbitrary orthogonal and diagonal directions accurately without quaternion degeneracy', () => {
      const up = new THREE.Vector3(0, 1, 0);
      const directions = [
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(-1, 0, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 0, -1),
        new THREE.Vector3(1, 1, 1).normalize(),
        new THREE.Vector3(-1, 2, -0.5).normalize()
      ];

      for (const dir of directions) {
        const quat = new THREE.Quaternion().setFromUnitVectors(up, dir).normalize();
        const testVec = up.clone().applyQuaternion(quat);
        expect(testVec.x).toBeCloseTo(dir.x, 4);
        expect(testVec.y).toBeCloseTo(dir.y, 4);
        expect(testVec.z).toBeCloseTo(dir.z, 4);
      }
    });
  });

  // ==========================================
  // SECTION 3: RAPID LIFECYCLE, MOUNTING & MODULE CHANGES
  // ==========================================

  describe('3. Rapid Lifecycle & Entity Mounting/Unmounting', () => {
    it('handles rapid entity creation and deletion from WorldRuntime document', () => {
      const runtime = createMockRuntime();

      // Rapidly add 50 entities
      for (let i = 0; i < 50; i++) {
        runtime.document.entities[`dynamic-${i}`] = {
          id: `dynamic-${i}`,
          name: `Dynamic ${i}`,
          capabilities: [
            { id: `cap-${i}`, type: 'hasVelocity' } as any,
            { id: `thrust-${i}`, type: 'physics.thruster', forceNewtons: 10 + i } as any
          ],
          transform: {
            position: [i * 0.1, 0, 0],
            rotation: { type: 'quaternion', value: [0, 0, 0, 1] }
          }
        };
      }

      const descriptorsAdd = extractVectorDescriptors(runtime);
      expect(descriptorsAdd.length).toBeGreaterThanOrEqual(50);

      // Rapidly delete half of the entities
      for (let i = 0; i < 25; i++) {
        delete runtime.document.entities[`dynamic-${i}`];
      }

      const descriptorsDel = extractVectorDescriptors(runtime);
      expect(descriptorsDel.length).toBeLessThan(descriptorsAdd.length);

      // Delete remaining entities
      runtime.document.entities = {};
      const descriptorsEmpty = extractVectorDescriptors(runtime);
      expect(descriptorsEmpty.length).toBe(0);
    });

    it('handles null/undefined runtime or missing document gracefully', () => {
      const descNull = extractVectorDescriptors(null as any);
      expect(descNull).toEqual([]);

      const descUndefined = extractVectorDescriptors(undefined as any);
      expect(descUndefined).toEqual([]);

      const descNoDoc = extractVectorDescriptors({} as any);
      expect(descNoDoc).toEqual([]);
    });

    it('handles module installation/uninstallation dynamically updating vectors', () => {
      const runtime = createMockRuntime({
        entities: {
          "ball-1": {
            id: "ball-1",
            name: "Ball",
            capabilities: [
              { id: "c1", type: "physics.rigidBody", isStatic: false } as any
            ],
            transform: { position: [0, 10, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
          }
        },
        installedModules: []
      });

      // Initially no gravity module installed -> 0 descriptors
      let desc = extractVectorDescriptors(runtime);
      expect(desc.filter(d => d.category === 'gravity_force').length).toBe(0);

      // Install core.gravity module
      runtime.document.installedModules = runtime.document.installedModules || [];
      runtime.document.installedModules.push({
        installationId: 'inst-3',
        moduleId: 'core.gravity',
        moduleVersion: '1.0.0',
        bindings: {},
        installedAtRevision: 1,
        owns: { observables: [], presentations: [], interactions: [], challenges: [] },
        configuration: { gravity: [0, -9.81, 0] }
      });

      desc = extractVectorDescriptors(runtime);
      const gravityDesc = desc.find(d => d.category === 'gravity_force');
      expect(gravityDesc).toBeDefined();
      expect(gravityDesc?.rawMagnitude).toBeCloseTo(9.81, 2);
      expect(gravityDesc?.unit).toBe('N');
    });

    it('handles spring forces connected to missing/non-existent entities gracefully', () => {
      const runtime = createMockRuntime({
        entities: {
          "box-spring": {
            id: "box-spring",
            name: "Box Spring",
            capabilities: [
              {
                id: "c-spring",
                type: "physics.spring",
                targetEntityId: "non-existent-target-id",
                stiffness: 100,
                restLengthMeters: 1.0
              } as any
            ],
            transform: { position: [0, 0, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } }
          }
        }
      });

      expect(() => extractVectorDescriptors(runtime)).not.toThrow();
      const descriptors = extractVectorDescriptors(runtime);
      const springDesc = descriptors.find(d => d.category === 'spring_force');
      expect(springDesc).toBeUndefined();
    });
  });

  // ==========================================
  // SECTION 4: REACT COMPONENT INTEGRITY & VISUAL BOUNDS
  // ==========================================

  describe('4. React Component Integrity & Visual Bounds', () => {
    it('renders SingleVectorArrow for valid descriptors without throwing React errors', () => {
      const validDescriptor: VectorDescriptor3D = {
        id: 'test-vec-1',
        entityId: 'entity-1',
        category: 'velocity',
        origin: new THREE.Vector3(0, 1, 0),
        direction: new THREE.Vector3(1, 0, 0),
        rawMagnitude: 5.0,
        displayLength: 1.25,
        unit: 'm/s',
        color: '#00f0ff',
        visible: true
      };

      // Silence expected React DOM non-standard R3F tag warnings in JSDOM environment
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => render(<SingleVectorArrow descriptor={validDescriptor} />)).not.toThrow();
      consoleSpy.mockRestore();
    });

    it('renders SingleVectorArrow as null when descriptor is invisible or rawMagnitude < 0.01', () => {
      const invisibleDescriptor: VectorDescriptor3D = {
        id: 'test-vec-invis',
        entityId: 'entity-1',
        category: 'velocity',
        origin: new THREE.Vector3(0, 0, 0),
        direction: new THREE.Vector3(0, 1, 0),
        rawMagnitude: 0.005,
        displayLength: 0.4,
        unit: 'm/s',
        color: '#00f0ff',
        visible: false
      };

      const { container } = render(<SingleVectorArrow descriptor={invisibleDescriptor} />);
      expect(container.firstChild).toBeNull();
    });

    it('renders VectorOverlayRenderer with runtime cleanly post-mount without throwing React errors', () => {
      const runtime = createMockRuntime();
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => render(<VectorOverlayRenderer runtime={runtime} />)).not.toThrow();
      consoleSpy.mockRestore();
    });
  });
});
