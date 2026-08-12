import { describe, it, expect, beforeEach } from 'vitest';
import { RapierPhysicsAdapter } from '../../src/adapters/physics/RapierPhysicsAdapter';
import { CanonicalWorldDocument } from '../../src/core/document/schema';

describe('Milestone 3 (R3) Comprehensive Empirical Physics Stress Harness', () => {
  let adapter: RapierPhysicsAdapter;

  beforeEach(async () => {
    adapter = new RapierPhysicsAdapter();
    await adapter.initialize();
  });

  describe('1. Continuous & Impulse Thruster Forces across Arbitrary Orientations & Anchor Offsets', () => {
    it('1.1 Continuous Thruster along cardinal & arbitrary non-aligned direction vectors', () => {
      // Direction [1, 2, 2], magnitude F = 30 N -> len = 3 -> normalized [1/3, 2/3, 2/3]
      // Force world = [10, 20, 20] N. Mass = 2.0 kg.
      // a = [5, 10, 10] m/s^2. For t = 1.0 s -> v = [5, 10, 10] m/s.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-arbitrary-dir',
        name: 'Arbitrary Direction Thruster',
        version: 1,
        entities: {
          craft: {
            id: 'craft',
            name: 'Craft',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 30.0,
                direction: [1, 2, 2],
                mode: 'continuous'
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 1 / 60;
      for (let i = 0; i < 60; i++) {
        adapter.step(dt);
      }

      const vel = adapter.getVelocity('craft')!;
      expect(vel[0]).toBeCloseTo(5.0, 2);
      expect(vel[1]).toBeCloseTo(10.0, 2);
      expect(vel[2]).toBeCloseTo(10.0, 2);
    });

    it('1.2 Continuous Thruster on body rotated by arbitrary quaternion', () => {
      // Rotation: 90 degrees around Y axis => quaternion [0, sin(45°), 0, cos(45°)] = [0, 0.7071068, 0, 0.7071068]
      // Thruster local direction: [0, 0, 1] (+Z local)
      // Rotated 90° around Y => world direction [+1, 0, 0] (+X world)
      // F = 20 N, m = 4.0 kg => a_X = 5 m/s^2. t = 1.0 s => v_X = 5.0 m/s.
      const s = Math.SQRT1_2; // 0.7071067811865475
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-rotated-body',
        name: 'Rotated Body Thruster',
        version: 1,
        entities: {
          ship: {
            id: 'ship',
            name: 'Spaceship',
            transform: {
              position: [0, 0, 0],
              rotation: { type: 'quaternion', value: [0, s, 0, s] }
            },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 4.0 },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 20.0,
                direction: [0, 0, 1],
                mode: 'continuous'
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      for (let i = 0; i < 60; i++) {
        adapter.step(1 / 60);
      }

      const vel = adapter.getVelocity('ship')!;
      expect(vel[0]).toBeCloseTo(5.0, 2);
      expect(Math.abs(vel[1])).toBeLessThan(1e-3);
      expect(Math.abs(vel[2])).toBeLessThan(1e-3);
    });

    it('1.3 Impulse Thruster Mode across orientations & substeps', () => {
      // Impulse mode applies J = F * dt each substep while active
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-impulse-mode',
        name: 'Impulse Mode Thruster',
        version: 1,
        entities: {
          probe: {
            id: 'probe',
            name: 'Space Probe',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 5.0 },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 50.0,
                direction: [0, 1, 0],
                mode: 'impulse'
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      // Execute 1 step with dt = 0.02s => F = 50 N, total impulse J = 50 * 0.02 = 1.0 Ns
      // v = J / m = 1.0 / 5.0 = 0.20 m/s
      adapter.step(0.02);

      const vel = adapter.getVelocity('probe')!;
      expect(vel[1]).toBeCloseTo(0.20, 3);
    });

    it('1.4 Thruster with arbitrary local anchor offsets generates torque tau = r x F', () => {
      // Body at [0,0,0]. Thruster offset r_local = [0, 0, 2.0]. Force direction = [0, 1, 0] (+Y).
      // F_mag = 10 N. Torque tau = r x F = [0, 0, 2] x [0, 10, 0] = [-20, 0, 0] N*m.
      // Expect angular velocity omega_X < 0.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-anchor-offset',
        name: 'Off-Center Anchor Thruster',
        version: 1,
        entities: {
          satellite: {
            id: 'satellite',
            name: 'Satellite',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              { id: 'coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 1, 1] } },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 10.0,
                direction: [0, 1, 0],
                mode: 'continuous',
                localTransform: { position: [0, 0, 2.0] }
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const state = adapter.getPhysicsState('satellite')!;
      expect(state.angularVelocity[0]).toBeLessThan(0); // tau_X is negative
      expect(Math.abs(state.angularVelocity[1])).toBeLessThan(1e-4);
      expect(Math.abs(state.angularVelocity[2])).toBeLessThan(1e-4);
    });

    it('1.5 Thruster localTransform.rotation relative to body orientation', () => {
      // Body unrotated. Thruster local rotation: 90 deg around Z => thruster direction [1, 0, 0] (+X) rotates to [0, 1, 0] (+Y).
      // Quaternion for 90 deg around Z: [0, 0, 0.7071068, 0.7071068]
      const s = Math.SQRT1_2;
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-local-rotation',
        name: 'Local Rotation Thruster',
        version: 1,
        entities: {
          craft: {
            id: 'craft',
            name: 'Craft',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 10.0,
                direction: [1, 0, 0],
                mode: 'continuous',
                localTransform: {
                  rotation: { type: 'quaternion', value: [0, 0, s, s] }
                }
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const vel = adapter.getVelocity('craft')!;
      // Force redirected to +Y => v_Y = (10/1) * 0.01 = 0.10 m/s
      expect(vel[1]).toBeCloseTo(0.10, 3);
      expect(Math.abs(vel[0])).toBeLessThan(1e-3);
    });
  });

  describe("2. Hooke's Law Spring Forces under Extreme Parameters, Stretch/Compression & Equal/Opposite Forces", () => {
    it('2.1 Stretched Spring (L > L0): Equal & Opposite Forces on Body A and Body B', () => {
      // Body A at [0,0,0], Body B at [4,0,0], L0 = 1.0 m, k = 200 N/m, m = 2.0 kg.
      // L = 4.0 m -> deltaL = +3.0 m. F_mag = 200 * 3.0 = 600 N.
      // Force on A = +600 N (+X towards B). Force on B = -600 N (-X towards A).
      // dt = 0.01 s => vA = +3.0 m/s, vB = -3.0 m/s.
      // Net force F_A + F_B = 0 => Total momentum P = m*vA + m*vB = 0.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-stretched-equal-opposite',
        name: 'Stretched Spring Equal Opposite',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              {
                id: 'sA',
                type: 'physics.spring',
                targetEntityId: 'bodyB',
                stiffness: 200.0,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [4, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const velA = adapter.getVelocity('bodyA')!;
      const velB = adapter.getVelocity('bodyB')!;

      expect(velA[0]).toBeCloseTo(3.0, 3);
      expect(velB[0]).toBeCloseTo(-3.0, 3);
      expect(velA[0] + velB[0]).toBeCloseTo(0.0, 5);
    });

    it('2.2 Compressed Spring (L < L0): Equal & Opposite Forces pushing bodies apart', () => {
      // Body A at [0,0,0], Body B at [0.5,0,0], L0 = 2.0 m, k = 100 N/m, m = 1.0 kg.
      // L = 0.5 m -> deltaL = -1.5 m. F_mag = -150 N.
      // Force on A = -150 N (-X). Force on B = +150 N (+X).
      // dt = 0.01 s => vA = -1.5 m/s, vB = +1.5 m/s.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-compressed-equal-opposite',
        name: 'Compressed Spring Equal Opposite',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 'sA',
                type: 'physics.spring',
                targetEntityId: 'bodyB',
                stiffness: 100.0,
                damping: 0,
                restLengthMeters: 2.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [0.5, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const velA = adapter.getVelocity('bodyA')!;
      const velB = adapter.getVelocity('bodyB')!;

      expect(velA[0]).toBeCloseTo(-1.5, 3);
      expect(velB[0]).toBeCloseTo(1.5, 3);
      expect(velA[0] + velB[0]).toBeCloseTo(0.0, 5);
    });

    it('2.3 Spring targeting fixed spatial point (targetPoint without bodyB)', () => {
      // Body A at [0,0,0], targetPoint = [3,0,0], L0 = 1.0 m, k = 100 N/m, m = 1.0 kg.
      // L = 3.0 m -> deltaL = 2.0 m -> F = +200 N (+X). dt = 0.01 => vA = 2.0 m/s.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-target-point',
        name: 'Spring Target Point',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 'sA',
                type: 'physics.spring',
                targetPoint: [3, 0, 0],
                stiffness: 100.0,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const velA = adapter.getVelocity('bodyA')!;
      expect(velA[0]).toBeCloseTo(2.0, 3);
    });

    it('2.4 Extreme Stiffness (k = 1e6 N/m) under substepping integration', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-extreme-k',
        name: 'Extreme Stiffness Spring',
        version: 1,
        entities: {
          anchor: {
            id: 'anchor',
            name: 'Anchor',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [{ id: 'rb1', type: 'physics.rigidBody', isStatic: true, massKg: 1.0 }]
          },
          bob: {
            id: 'bob',
            name: 'Bob',
            transform: { position: [1.05, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 's1',
                type: 'physics.spring',
                targetEntityId: 'anchor',
                stiffness: 1e6,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      // Run 60 frames (1 second total) with substeps
      let isFinite = true;
      for (let i = 0; i < 60; i++) {
        adapter.step(1 / 60);
        const state = adapter.getPhysicsState('bob');
        if (!state || !Number.isFinite(state.position[0]) || !Number.isFinite(state.linearVelocity[0])) {
          isFinite = false;
          break;
        }
      }

      expect(isFinite).toBe(true);
    });

    it('2.5 Extreme Viscous Damping (c = 1e4 Ns/m) stability check', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-extreme-c',
        name: 'Extreme Damping Spring',
        version: 1,
        entities: {
          anchor: {
            id: 'anchor',
            name: 'Anchor',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [{ id: 'rb1', type: 'physics.rigidBody', isStatic: true, massKg: 1.0 }]
          },
          bob: {
            id: 'bob',
            name: 'Bob',
            transform: { position: [1.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 's1',
                type: 'physics.spring',
                targetEntityId: 'anchor',
                stiffness: 10.0,
                damping: 1e4,
                restLengthMeters: 1.0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.setPhysicsState('bob', {
        position: [1.0, 0, 0],
        rotation: [0, 0, 0, 1],
        linearVelocity: [10.0, 0, 0],
        angularVelocity: [0, 0, 0]
      });

      adapter.step(1 / 60);
      const state = adapter.getPhysicsState('bob')!;
      expect(Number.isFinite(state.linearVelocity[0])).toBe(true);
    });

    it('2.6 Flaw Probe: Zero distance coincidence (L = 0, L0 = 2.0 m)', () => {
      // Body A and Body B both at [0,0,0]. L = 0 < 1e-8.
      // Expected physical force: Compression deltaL = -2.0 m -> max repulsion pushing bodies apart.
      // Actual implementation: `if (L < 1e-8) continue;` skips spring calculation completely!
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-coincidence',
        name: 'Spring Zero Distance Coincidence',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'sA', type: 'physics.spring', targetEntityId: 'bodyB', stiffness: 100.0, damping: 0, restLengthMeters: 2.0 }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const velA = adapter.getVelocity('bodyA')!;
      const velB = adapter.getVelocity('bodyB')!;

      // Document empirical flaw: Zero force is applied when bodies coincide at L = 0
      const isZeroVelocity = Math.abs(velA[0]) < 1e-6 && Math.abs(velB[0]) < 1e-6;
      expect(isZeroVelocity).toBe(true); // Confirms the bug: zero distance skips force calculation!
    });

    it('2.7 Spring with anchor point offsets on Body A and Body B', () => {
      // Body A at [0,0,0], anchor A at [0, 1, 0] => world anchor A = [0, 1, 0]
      // Body B at [5,0,0], anchor B at [0, 1, 0] => world anchor B = [5, 1, 0]
      // Vector between world anchors = [5, 0, 0] (length 5.0 m).
      // L0 = 1.0 m, k = 100 N/m => deltaL = 4.0 m -> F_mag = 400 N (+X on A).
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-anchor-offsets',
        name: 'Spring Anchor Offsets',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              {
                id: 'sA',
                type: 'physics.spring',
                targetEntityId: 'bodyB',
                connectedAnchorPoint: [0, 1, 0],
                targetAnchorPoint: [0, 1, 0],
                stiffness: 100.0,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [5, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const velA = adapter.getVelocity('bodyA')!;
      // F = 400 N (+X), m = 2.0 kg, dt = 0.01 s => vA_X = 2.0 m/s
      expect(velA[0]).toBeCloseTo(2.0, 3);
      expect(Math.abs(velA[1])).toBeLessThan(1e-3);
    });
  });

  describe('3. Dynamic Rigid Body Mass Initialization without Colliders (massKg > 0)', () => {
    it('3.1 Dynamic rigid body mass initialization WITHOUT colliders (massKg = 5.0 kg)', () => {
      // Rigid body created with massKg = 5.0, no collider.
      // Thruster force F = 20 N (+X) applied for t = 1.0 s.
      // Theoretical velocity v = (F / m) * t = (20 / 5.0) * 1.0 = 4.0 m/s.
      // If mass was 0, body would have Infinite/NaN acceleration.
      // If mass was 1 (Rapier default), velocity would be 20 m/s.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'mass-nocollider-5kg',
        name: 'Mass No Collider 5kg',
        version: 1,
        entities: {
          box: {
            id: 'box',
            name: 'Box',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 5.0 },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 20.0,
                direction: [1, 0, 0],
                mode: 'continuous'
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      for (let i = 0; i < 60; i++) {
        adapter.step(1 / 60);
      }

      const vel = adapter.getVelocity('box')!;
      // Verify body mass was correctly set to 5.0 kg in Rapier!
      expect(vel[0]).toBeCloseTo(4.0, 2);
    });

    it('3.2 Dynamic rigid body with massKg = 0 without colliders handling', () => {
      // Body created with massKg = 0 and no collider.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'mass-zero-nocollider',
        name: 'Mass Zero No Collider',
        version: 1,
        entities: {
          zeroBox: {
            id: 'zeroBox',
            name: 'Zero Box',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 0 },
              { id: 'th', type: 'physics.thruster', forceMagnitudeN: 10.0, direction: [1, 0, 0] }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(1 / 60);

      const state = adapter.getPhysicsState('zeroBox')!;
      // Rapier defaults mass when massKg <= 0, keeping velocity finite
      expect(Number.isFinite(state.linearVelocity[0])).toBe(true);
    });

    it('3.3 Dynamic rigid body WITH collider and massKg = 10.0 kg sets density correctly', () => {
      // Box size 1x1x1 (volume = 1.0 m^3). massKg = 10.0 kg => density = 10.0 kg/m^3.
      // F = 50 N (+X) for 1.0 s => v = (50 / 10.0) * 1.0 = 5.0 m/s.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'mass-with-collider',
        name: 'Mass With Collider',
        version: 1,
        entities: {
          cube: {
            id: 'cube',
            name: 'Cube',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 10.0 },
              { id: 'coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 1, 1] } },
              { id: 'th', type: 'physics.thruster', forceMagnitudeN: 50.0, direction: [1, 0, 0], mode: 'continuous' }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      for (let i = 0; i < 60; i++) {
        adapter.step(1 / 60);
      }

      const vel = adapter.getVelocity('cube')!;
      expect(vel[0]).toBeCloseTo(5.0, 2);
    });
  });

  describe('4. Numerical Stability (No NaN / Inf) over 1000 Physics Steps under Various dt Values', () => {
    function createComplexWorldDocument(): CanonicalWorldDocument {
      return {
        schemaVersion: '1.0.0',
        id: 'stability-1000-steps',
        name: 'Numerical Stability World',
        version: 1,
        installedModules: [{ moduleId: 'core.gravity', enabled: true, configuration: { gravity: [0, -9.81, 0] } }],
        entities: {
          fixedBase: {
            id: 'fixedBase',
            name: 'Fixed Base',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [{ id: 'rb1', type: 'physics.rigidBody', isStatic: true, massKg: 100.0 }]
          },
          rover: {
            id: 'rover',
            name: 'Rover',
            transform: { position: [2.0, 5.0, 0], rotation: { type: 'quaternion', value: [0, 0.7071068, 0, 0.7071068] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: 3.5 },
              { id: 'coll2', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 0.5, 1.5] } },
              { id: 'th2', type: 'physics.thruster', forceMagnitudeN: 15.0, direction: [0, 0, 1], mode: 'continuous' },
              {
                id: 's2',
                type: 'physics.spring',
                targetEntityId: 'fixedBase',
                stiffness: 250.0,
                damping: 5.0,
                restLengthMeters: 3.0
              }
            ]
          },
          satellite: {
            id: 'satellite',
            name: 'Satellite',
            transform: { position: [-3.0, 8.0, 4.0], rotation: { type: 'quaternion', value: [0.3826834, 0, 0, 0.9238795] } },
            capabilities: [
              { id: 'rb3', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              { id: 'th3', type: 'physics.thruster', forceMagnitudeN: 25.0, direction: [1, 1, 0], mode: 'impulse' },
              {
                id: 's3',
                type: 'physics.spring',
                targetEntityId: 'rover',
                stiffness: 150.0,
                damping: 2.0,
                restLengthMeters: 4.0
              }
            ]
          }
        }
      };
    }

    it('4.1 1000 physics steps at standard frame dt = 1/60 s (~16.67 ms)', () => {
      const doc = createComplexWorldDocument();
      adapter.reconcile(doc);

      for (let step = 1; step <= 1000; step++) {
        adapter.step(1 / 60);

        for (const entityId of ['fixedBase', 'rover', 'satellite']) {
          const state = adapter.getPhysicsState(entityId)!;
          const posValid = state.position.every(v => Number.isFinite(v));
          const rotValid = state.rotation.every(v => Number.isFinite(v));
          const velValid = state.linearVelocity.every(v => Number.isFinite(v));
          const angValid = state.angularVelocity.every(v => Number.isFinite(v));

          expect(posValid, `NaN/Inf position at step ${step} on ${entityId}`).toBe(true);
          expect(rotValid, `NaN/Inf rotation at step ${step} on ${entityId}`).toBe(true);
          expect(velValid, `NaN/Inf linear velocity at step ${step} on ${entityId}`).toBe(true);
          expect(angValid, `NaN/Inf angular velocity at step ${step} on ${entityId}`).toBe(true);
        }
      }
    });

    it('4.2 1000 physics steps at high frequency dt = 1/120 s (~8.33 ms)', () => {
      const doc = createComplexWorldDocument();
      adapter.reconcile(doc);

      for (let step = 1; step <= 1000; step++) {
        adapter.step(1 / 120);

        for (const entityId of ['fixedBase', 'rover', 'satellite']) {
          const state = adapter.getPhysicsState(entityId)!;
          expect(state.position.every(v => Number.isFinite(v))).toBe(true);
          expect(state.linearVelocity.every(v => Number.isFinite(v))).toBe(true);
        }
      }
    });

    it('4.3 1000 physics steps at low frequency dt = 1/30 s (~33.33 ms)', () => {
      const doc = createComplexWorldDocument();
      adapter.reconcile(doc);

      for (let step = 1; step <= 1000; step++) {
        adapter.step(1 / 30);

        for (const entityId of ['fixedBase', 'rover', 'satellite']) {
          const state = adapter.getPhysicsState(entityId)!;
          expect(state.position.every(v => Number.isFinite(v))).toBe(true);
          expect(state.linearVelocity.every(v => Number.isFinite(v))).toBe(true);
        }
      }
    });

    it('4.4 1000 physics steps at large timestep dt = 0.1 s (stressing substepper)', () => {
      const doc = createComplexWorldDocument();
      adapter.reconcile(doc);

      for (let step = 1; step <= 1000; step++) {
        adapter.step(0.1);

        for (const entityId of ['fixedBase', 'rover', 'satellite']) {
          const state = adapter.getPhysicsState(entityId)!;
          expect(state.position.every(v => Number.isFinite(v))).toBe(true);
          expect(state.linearVelocity.every(v => Number.isFinite(v))).toBe(true);
        }
      }
    });

    it('4.5 1000 physics steps under extreme stiffness (k = 50,000 N/m) and high velocity', () => {
      const doc = createComplexWorldDocument();
      // Set spring stiffness to extreme value
      (doc.entities.rover.capabilities[3] as any).stiffness = 50000.0;
      adapter.reconcile(doc);

      // Give rover initial velocity of 100 m/s
      adapter.setPhysicsState('rover', {
        position: [2.0, 5.0, 0],
        rotation: [0, 0.7071068, 0, 0.7071068],
        linearVelocity: [100.0, 0, 0],
        angularVelocity: [0, 0, 0]
      });

      for (let step = 1; step <= 1000; step++) {
        adapter.step(1 / 60);

        const state = adapter.getPhysicsState('rover')!;
        expect(Number.isFinite(state.position[0])).toBe(true);
        expect(Number.isFinite(state.linearVelocity[0])).toBe(true);
      }
    });
  });
});
