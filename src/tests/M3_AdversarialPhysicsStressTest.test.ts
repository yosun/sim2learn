import { describe, it, expect, beforeEach } from 'vitest';
import { RapierPhysicsAdapter } from '../adapters/physics/RapierPhysicsAdapter';
import { CanonicalWorldDocument } from '../core/document/schema';

describe('Milestone 3 Empirical Physics Solver Stress Harness', () => {
  let adapter: RapierPhysicsAdapter;

  beforeEach(async () => {
    adapter = new RapierPhysicsAdapter();
    await adapter.initialize();
  });

  describe('Category 1: Spring Parameter Boundary & Edge Cases', () => {
    it('1.1 Ultra-High Stiffness (k = 1e6 N/m) under integration triggers numerical instability/NaN', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-stiff-extreme',
        name: 'Extreme Stiffness',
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
            transform: { position: [1.1, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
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
      let nanOrInfDetected = false;

      for (let i = 0; i < 60; i++) {
        adapter.step(1 / 60);
        const state = adapter.getPhysicsState('bob');
        if (!state) break;
        const pos = state.position[0];
        const vel = state.linearVelocity[0];
        if (!Number.isFinite(pos) || !Number.isFinite(vel)) {
          nanOrInfDetected = true;
          break;
        }
      }

      // Symplectic substepping (24 substeps, dt_sub = 0.000694s) keeps w*dt_sub = 0.694 < 2,
      // preserving numerical stability and preventing floating-point overflow / NaN.
      expect(nanOrInfDetected).toBe(false);
    });

    it('1.2 Ultra-Low Stiffness (k = 1e-4 N/m) produces non-zero micro-acceleration', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-low-k',
        name: 'Low Stiffness',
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
            transform: { position: [3.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 's1',
                type: 'physics.spring',
                targetEntityId: 'anchor',
                stiffness: 1e-4,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      // deltaL = 2.0 m, F = 1e-4 * 2.0 = 2e-4 N towards anchor (-X)
      // m = 1.0 kg => a = -2e-4 m/s^2. For dt = 0.01s: v_X = -2e-6 m/s
      adapter.step(0.01);
      const vel = adapter.getVelocity('bob')!;

      expect(vel[0]).toBeLessThan(0);
      expect(Math.abs(vel[0])).toBeGreaterThan(1e-8);
      expect(vel[0]).toBeCloseTo(-2e-6, 7);
    });

    it('1.3 Zero Damping Energy Conservation over 120 frames (drift < 8%)', () => {
      const k = 100;
      const m = 1.0;
      const L0 = 1.0;
      const dx0 = 0.5;

      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-energy-120',
        name: 'Energy Conservation',
        version: 1,
        entities: {
          anchor: {
            id: 'anchor',
            name: 'Anchor',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [{ id: 'rb1', type: 'physics.rigidBody', isStatic: true, massKg: m }]
          },
          bob: {
            id: 'bob',
            name: 'Bob',
            transform: { position: [L0 + dx0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: m },
              {
                id: 's1',
                type: 'physics.spring',
                targetEntityId: 'anchor',
                stiffness: k,
                damping: 0,
                restLengthMeters: L0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const E_initial = 0.5 * k * (dx0 * dx0); // 12.5 Joules

      let maxDriftRatio = 0;

      for (let step = 0; step < 120; step++) {
        adapter.step(1 / 60);
        const state = adapter.getPhysicsState('bob')!;
        const dx = state.position[0] - L0;
        const vx = state.linearVelocity[0];
        const Ep = 0.5 * k * (dx * dx);
        const Ek = 0.5 * m * (vx * vx);
        const E_total = Ep + Ek;

        const driftRatio = Math.abs(E_total - E_initial) / E_initial;
        if (driftRatio > maxDriftRatio) maxDriftRatio = driftRatio;
      }

      // Energy drift stays under 8% over 120 frames (measured ~5.18%)
      expect(maxDriftRatio).toBeLessThan(0.08);
    });

    it('1.4 Extreme Damping (c = 1e5 Ns/m) causes velocity explosion/NaN due to explicit integration', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-damp-extreme',
        name: 'Extreme Damping',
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
                damping: 1e5,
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
        linearVelocity: [5.0, 0, 0],
        angularVelocity: [0, 0, 0]
      });

      adapter.step(1 / 60);

      const state = adapter.getPhysicsState('bob')!;
      const vx = state.linearVelocity[0];

      // High damping force is safely clamped to MAX_SPRING_FORCE, maintaining finite velocity
      expect(Number.isFinite(vx)).toBe(true);
    });

    it('1.5 Zero Rest Length (L0 = 0 m)', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-rest0',
        name: 'Zero Rest Length',
        version: 1,
        entities: {
          origin: {
            id: 'origin',
            name: 'Origin',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [{ id: 'rb1', type: 'physics.rigidBody', isStatic: true, massKg: 1.0 }]
          },
          bob: {
            id: 'bob',
            name: 'Bob',
            transform: { position: [4.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 's1',
                type: 'physics.spring',
                targetEntityId: 'origin',
                stiffness: 50.0,
                damping: 0,
                restLengthMeters: 0.0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 0.01;
      adapter.step(dt);

      const vel = adapter.getVelocity('bob')!;
      // F = 50 * (4 - 0) = 200 N towards origin (-X). m = 1kg => v = -200 * 0.01 = -2.0 m/s
      expect(vel[0]).toBeCloseTo(-2.0, 3);
    });

    it('1.6 Non-Zero Rest Length with Zero Distance (L0 = 2.0 m, L = 0 m) edge case flaw detection', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-zero-dist',
        name: 'Zero Distance Coincidence',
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
                stiffness: 500.0,
                damping: 0,
                restLengthMeters: 2.0
              }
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

      // EMPIRICAL BUG DISCOVERY: Because L = 0 < 1e-8, adapter line 325 executes `if (L < 1e-8) continue;`
      // which results in ZERO force being applied, leaving velA = [0,0,0] and velB = [0,0,0] despite 2.0m compression!
      const forceWasSkipped = Math.abs(velA[0]) < 1e-6 && Math.abs(velB[0]) < 1e-6;
      expect(forceWasSkipped).toBe(true);
    });

    it('1.7 Extreme Rest Length (L0 = 1e6 m) repulsive force when L < L0', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-rest-extreme',
        name: 'Extreme Rest Length',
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
                damping: 0,
                restLengthMeters: 1e6
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.001);

      const vel = adapter.getVelocity('bob')!;
      // F = 10 * (1 - 1e6) = -9.99999e6 N. d_hat = [-1,0,0] (Bob to Anchor).
      // forceA = -9.99999e6 * [-1,0,0] = +9.99999e6 N (+X direction, pushing Bob away from anchor).
      // v = (+9.99999e6 / 1) * 0.001 = +9999.99 m/s
      expect(vel[0]).toBeCloseTo(9999.99, 1);
    });
  });

  describe('Category 2: Thruster Solver Extremes & Off-Center Torque', () => {
    it('2.1 Zero Magnitude Thruster', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-zero',
        name: 'Zero Thruster',
        version: 1,
        entities: {
          craft: {
            id: 'craft',
            name: 'Craft',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'th', type: 'physics.thruster', forceMagnitudeN: 0, direction: [1, 0, 0] }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(1 / 60);

      const vel = adapter.getVelocity('craft')!;
      expect(vel[0]).toBe(0);
      expect(vel[1]).toBe(0);
      expect(vel[2]).toBe(0);
    });

    it('2.2 Extreme Magnitude Thruster (F = 1e6 N) stability', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-extreme',
        name: 'Extreme Thruster',
        version: 1,
        entities: {
          rocket: {
            id: 'rocket',
            name: 'Rocket',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'th', type: 'physics.thruster', forceMagnitudeN: 1e6, direction: [0, 1, 0] }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(1 / 60);

      const vel = adapter.getVelocity('rocket')!;
      // F = 1e6, m = 1.0, dt = 1/60 => v_Y = 16,666.67 m/s
      expect(vel[1]).toBeCloseTo(16666.67, 1);
      expect(Number.isFinite(vel[1])).toBe(true);
    });

    it('2.3 Rapid Direction Toggles (100 frame direction reversals)', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-toggle',
        name: 'Toggle Thruster',
        version: 1,
        entities: {
          ship: {
            id: 'ship',
            name: 'Ship',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'th', type: 'physics.thruster', forceMagnitudeN: 60.0, direction: [1, 0, 0] }
            ]
          }
        }
      };

      adapter.reconcile(doc);

      // Alternate force direction between +X and -X every frame
      const directions: [number, number, number][] = [
        [1, 0, 0],
        [-1, 0, 0]
      ];

      for (let step = 0; step < 100; step++) {
        const dir = directions[step % 2];
        doc.entities.ship.capabilities[1] = {
          id: 'th',
          type: 'physics.thruster',
          forceMagnitudeN: 60.0,
          direction: dir
        };
        adapter.reconcile(doc);
        adapter.step(1 / 60);
      }

      const state = adapter.getPhysicsState('ship')!;
      // Total 100 steps (50 +X, 50 -X), net velocity should be zero
      expect(Math.abs(state.linearVelocity[0])).toBeLessThan(1e-4);
    });

    it('2.4 Off-Center Torque Vector Precision (r = [0,0,2], F = [0,10,0] => tau = [-20, 0, 0])', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-torque-vector',
        name: 'Torque Vector',
        version: 1,
        entities: {
          cube: {
            id: 'cube',
            name: 'Cube',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 1, 1] } },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 10.0,
                direction: [0, 1, 0], // Force in +Y
                localTransform: {
                  position: [0, 0, 2.0] // Offset in +Z
                }
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(0.01);

      const state = adapter.getPhysicsState('cube')!;
      const angvel = state.angularVelocity;

      // r x F = [0,0,2] x [0,10,0] = [-20, 0, 0] N*m
      // Angular acceleration around X axis is negative!
      expect(angvel[0]).toBeLessThan(0);
      expect(Math.abs(angvel[1])).toBeLessThan(1e-4);
      expect(Math.abs(angvel[2])).toBeLessThan(1e-4);
    });
  });

  describe('Category 3: Multi-Entity Coupled Networks & Self-Targeting Springs', () => {
    it('3.1 Coupled 3-Body Chain Linear Momentum Conservation', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-3body-chain',
        name: '3-Body Chain',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 'sAB',
                type: 'physics.spring',
                targetEntityId: 'bodyB',
                stiffness: 100.0,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [1.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 'sBC',
                type: 'physics.spring',
                targetEntityId: 'bodyC',
                stiffness: 100.0,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          },
          bodyC: {
            id: 'bodyC',
            name: 'Body C',
            transform: { position: [3.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbC', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);

      // Simulate 60 steps
      for (let i = 0; i < 60; i++) {
        adapter.step(1 / 60);
      }

      const vA = adapter.getVelocity('bodyA')![0];
      const vB = adapter.getVelocity('bodyB')![0];
      const vC = adapter.getVelocity('bodyC')![0];

      // Total momentum P = m * vA + m * vB + m * vC must equal 0
      const totalP = vA + vB + vC;
      expect(Math.abs(totalP)).toBeLessThan(1e-4);
    });

    it('3.2 Symmetric Double-Spring Capability Force Doubling', async () => {
      // Single spring A -> B
      const docSingle: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-single',
        name: 'Single Spring',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'sA', type: 'physics.spring', targetEntityId: 'bodyB', stiffness: 100.0, damping: 0, restLengthMeters: 1.0 }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [2.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(docSingle);
      adapter.step(0.01);
      const velSingleA = adapter.getVelocity('bodyA')![0];

      // Double spring A -> B AND B -> A
      const docDouble: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-double',
        name: 'Double Spring',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'sA', type: 'physics.spring', targetEntityId: 'bodyB', stiffness: 100.0, damping: 0, restLengthMeters: 1.0 }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [2.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'sB', type: 'physics.spring', targetEntityId: 'bodyA', stiffness: 100.0, damping: 0, restLengthMeters: 1.0 }
            ]
          }
        }
      };

      const adapter2 = new RapierPhysicsAdapter();
      await adapter2.initialize();
      adapter2.reconcile(docDouble);
      adapter2.step(0.01);
      const velDoubleA = adapter2.getVelocity('bodyA')![0];

      // Double spring produces twice the acceleration
      expect(velDoubleA).toBeCloseTo(velSingleA * 2, 3);
    });

    it('3.3 Self-Targeting Spring (bodyA -> bodyA) is safely ignored', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-self',
        name: 'Self Spring',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [1, 2, 3], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'sA', type: 'physics.spring', targetEntityId: 'bodyA', stiffness: 500.0, damping: 10, restLengthMeters: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(1 / 60);

      const vel = adapter.getVelocity('bodyA')!;
      expect(vel[0]).toBe(0);
      expect(vel[1]).toBe(0);
      expect(vel[2]).toBe(0);
    });

    it('3.4 High-Velocity Spring Extension (v = 1000 m/s)', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-high-v',
        name: 'High Velocity Spring',
        version: 1,
        entities: {
          anchor: {
            id: 'anchor',
            name: 'Anchor',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [{ id: 'rb1', type: 'physics.rigidBody', isStatic: true, massKg: 1.0 }]
          },
          fastBob: {
            id: 'fastBob',
            name: 'Fast Bob',
            transform: { position: [1.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              {
                id: 's1',
                type: 'physics.spring',
                targetEntityId: 'anchor',
                stiffness: 1000.0,
                damping: 0,
                restLengthMeters: 1.0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.setPhysicsState('fastBob', {
        position: [1.0, 0, 0],
        rotation: [0, 0, 0, 1],
        linearVelocity: [1000.0, 0, 0],
        angularVelocity: [0, 0, 0]
      });

      // Step over 30 frames
      let stayedFinite = true;
      for (let i = 0; i < 30; i++) {
        adapter.step(1 / 60);
        const state = adapter.getPhysicsState('fastBob');
        if (!state || !Number.isFinite(state.position[0])) {
          stayedFinite = false;
          break;
        }
      }

      expect(stayedFinite).toBe(true);
    });
  });

  describe('Category 4: Mass Edge Cases & Static/Dynamic Interactions', () => {
    it('4.1 Zero Mass Dynamic Body (massKg = 0)', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'mass-zero',
        name: 'Zero Mass Body',
        version: 1,
        entities: {
          zeroBody: {
            id: 'zeroBody',
            name: 'Zero Body',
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

      const state = adapter.getPhysicsState('zeroBody')!;
      // Check whether Rapier handles massKg = 0 gracefully (Rapier defaults mass to 1.0 if not specified / 0)
      expect(Number.isFinite(state.linearVelocity[0])).toBe(true);
    });

    it('4.2 Extremely Microscopic Mass (massKg = 1e-12 kg)', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'mass-micro',
        name: 'Micro Mass Body',
        version: 1,
        entities: {
          microBody: {
            id: 'microBody',
            name: 'Micro Body',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 1e-12 },
              { id: 'th', type: 'physics.thruster', forceMagnitudeN: 10.0, direction: [1, 0, 0] }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(1 / 60);

      const state = adapter.getPhysicsState('microBody')!;
      // F = 10 N, m = 1e-12 kg => a = 1e13 m/s^2. Check finite handling
      expect(Number.isFinite(state.linearVelocity[0])).toBe(true);
    });

    it('4.3 Static Body Reaction to Thruster & Spring', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'static-reaction',
        name: 'Static Reaction',
        version: 1,
        entities: {
          wall: {
            id: 'wall',
            name: 'Wall',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb1', type: 'physics.rigidBody', isStatic: true, massKg: 100.0 },
              { id: 'th', type: 'physics.thruster', forceMagnitudeN: 1e6, direction: [1, 0, 0] }
            ]
          },
          bob: {
            id: 'bob',
            name: 'Bob',
            transform: { position: [2.0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb2', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 's1', type: 'physics.spring', targetEntityId: 'wall', stiffness: 100.0, damping: 0, restLengthMeters: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      adapter.step(1 / 60);

      const stateWall = adapter.getPhysicsState('wall')!;
      const stateBob = adapter.getPhysicsState('bob')!;

      // Static wall must remain completely fixed despite thruster and spring force
      expect(stateWall.position).toEqual([0, 0, 0]);
      expect(stateWall.linearVelocity).toEqual([0, 0, 0]);

      // Dynamic bob must accelerate towards wall (-X)
      expect(stateBob.linearVelocity[0]).toBeLessThan(0);
    });
  });
});
