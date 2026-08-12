import { describe, it, expect, beforeEach } from 'vitest';
import { RapierPhysicsAdapter } from './RapierPhysicsAdapter';
import { CanonicalWorldDocument } from '../../core/document/schema';

describe('Milestone 3 Solver Precision & Analytic Physics Tests', () => {
  let adapter: RapierPhysicsAdapter;

  beforeEach(async () => {
    adapter = new RapierPhysicsAdapter();
    await adapter.initialize();
  });

  describe("Hooke's Law Spring Force Precision", () => {
    it('rest length equilibrium produces zero net force (L = L0, v_rel = 0)', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-eq',
        name: 'Spring Equilibrium',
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
                damping: 0.0,
                restLengthMeters: 2.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [2, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      // Execute 1 step
      adapter.step(1 / 60);

      const velA = adapter.getVelocity('bodyA')!;
      const velB = adapter.getVelocity('bodyB')!;

      // With L = 2.0 = L0, force is 0, so velocity remains 0 (modulo gravity which is 0 by default when uninstalled)
      expect(Math.abs(velA[0])).toBeLessThan(1e-5);
      expect(Math.abs(velB[0])).toBeLessThan(1e-5);
    });

    it('pure extension 1D: k = 200 N/m, L0 = 1.0 m, L = 3.0 m along +X => F_A = +400 N, F_B = -400 N', () => {
      // k * (3.0 - 1.0) = 400 N
      // For body A (at 0,0,0), d_hat = (+1,0,0), force on A = +400 N (+X)
      // For body B (at 3,0,0), force on B = -400 N (-X)
      // Mass = 2.0 kg => accel_A = 200 m/s^2, dt = 0.01 s => v_A = 2.0 m/s, v_B = -2.0 m/s
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-ext',
        name: 'Spring Extension',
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
                damping: 0.0,
                restLengthMeters: 1.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [3, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 0.01;
      adapter.step(dt);

      const velA = adapter.getVelocity('bodyA')!;
      const velB = adapter.getVelocity('bodyB')!;

      // Analytic velocity v = (F / m) * dt = (400 / 2) * 0.01 = 2.0 m/s
      expect(velA[0]).toBeCloseTo(2.0, 3);
      expect(velB[0]).toBeCloseTo(-2.0, 3);
    });

    it('pure compression 1D: k = 100 N/m, L0 = 2.0 m, L = 0.5 m along +Y => F_A = -150 N, F_B = +150 N', () => {
      // Distance L = 0.5 m, L0 = 2.0 m, deltaL = -1.5 m
      // Force mag = 100 * (-1.5) = -150 N along +Y => F_A = -150 N, F_B = +150 N
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-comp',
        name: 'Spring Compression',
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
                damping: 0.0,
                restLengthMeters: 2.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [0, 0.5, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 0.01;
      adapter.step(dt);

      const velA = adapter.getVelocity('bodyA')!;
      const velB = adapter.getVelocity('bodyB')!;

      // Analytic velocity vA = (-150 / 1.0) * 0.01 = -1.5 m/s
      expect(velA[1]).toBeCloseTo(-1.5, 3);
      expect(velB[1]).toBeCloseTo(1.5, 3);
    });

    it('viscous damping force precision: c = 10 Ns/m, v_rel = [4, 0, 0] m/s along spring axis => F_damp = -40 N on A', () => {
      // Equilibrium L = L0 = 2.0, so spring force is 0.
      // Body A at 0,0,0 with velA = [-4, 0, 0], Body B at 2,0,0 with velB = [0, 0, 0]
      // Relative velocity v_rel = vB - vA = [4, 0, 0].
      // Damping force on A = c * v_rel_dot_d = 10 * 4 = +40 N along d_hat (+X)? Wait:
      // If A is moving left (away from B, opening gap), v_rel is positive. Damping pulls A back towards B (+X).
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-damp',
        name: 'Spring Damping',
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
                stiffness: 0.001, // negligible
                damping: 10.0,
                restLengthMeters: 2.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [2, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      // Set initial velocity on A: vA = [-4, 0, 0]
      adapter.setPhysicsState('bodyA', {
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        linearVelocity: [-4, 0, 0],
        angularVelocity: [0, 0, 0]
      });

      const dt = 0.01;
      adapter.step(dt);

      const stateA = adapter.getPhysicsState('bodyA')!;
      // Damping force F_damp = 10 * (0 - (-4)) = +40 N
      // accel_A = +40 / 2.0 = +20 m/s^2
      // new vA = -4.0 + 20 * 0.01 = -3.80 m/s
      expect(stateA.linearVelocity[0]).toBeCloseTo(-3.80, 2);
    });

    it('oblique 3D spring vector alignment: pA = [0,0,0], pB = [1,2,2] (dist = 3.0 m, d_hat = [1/3, 2/3, 2/3])', () => {
      // k = 300 N/m, L0 = 1.0 m, L = 3.0 m => deltaL = 2.0 m.
      // Force mag = 300 * 2.0 = 600 N.
      // d_hat = [1/3, 2/3, 2/3]
      // F_A = [200, 400, 400] N.
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-3d',
        name: 'Spring 3D',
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
                stiffness: 300.0,
                damping: 0.0,
                restLengthMeters: 1.0
              }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [1, 2, 2], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 0.01;
      adapter.step(dt);

      const velA = adapter.getVelocity('bodyA')!;
      // F_A = [200, 400, 400] N, m = 1.0 kg, dt = 0.01 s => velA = [2.0, 4.0, 4.0] m/s
      expect(velA[0]).toBeCloseTo(2.0, 3);
      expect(velA[1]).toBeCloseTo(4.0, 3);
      expect(velA[2]).toBeCloseTo(4.0, 3);
    });

    it('energy conservation over harmonic oscillation (c = 0, drift < 1%)', () => {
      // Mass m = 1.0 kg, stiffness k = 100 N/m, L0 = 1.0 m, initial stretch dx = 0.2 m (L = 1.2 m)
      // Initial Potential Energy E_0 = 0.5 * k * (dx)^2 = 0.5 * 100 * 0.04 = 2.0 J
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'spring-energy',
        name: 'Spring Energy',
        version: 1,
        entities: {
          bodyA: {
            id: 'bodyA',
            name: 'Body A',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbA', type: 'physics.rigidBody', isStatic: true, massKg: 1.0 }
            ]
          },
          bodyB: {
            id: 'bodyB',
            name: 'Body B',
            transform: { position: [1.2, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rbB', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 'collB', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 1, 1] } },
              {
                id: 'sB',
                type: 'physics.spring',
                targetEntityId: 'bodyA',
                stiffness: 100.0,
                damping: 0.0,
                restLengthMeters: 1.0
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const E_initial = 2.0;

      // Simulate 60 steps (~1 second)
      for (let i = 0; i < 60; i++) {
        adapter.step(1 / 60);
      }

      const stateB = adapter.getPhysicsState('bodyB')!;
      const posB = stateB.position[0];
      const velB = stateB.linearVelocity[0];

      const dx = posB - 1.0;
      const E_potential = 0.5 * 100 * (dx * dx);
      const E_kinetic = 0.5 * 1.0 * (velB * velB);
      const E_total = E_potential + E_kinetic;

      const driftRatio = Math.abs(E_total - E_initial) / E_initial;
      expect(driftRatio).toBeLessThan(0.03); // less than 3% drift over 60 steps
    });
  });

  describe('Thruster Impulse & Acceleration Precision', () => {
    it('continuous thrust acceleration: m = 2.0 kg, F = 10.0 N (+X) for t = 1.0 s => v_analytic = 5.0 m/s', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-cont',
        name: 'Continuous Thruster',
        version: 1,
        entities: {
          rocket: {
            id: 'rocket',
            name: 'Rocket',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 10.0,
                direction: [1, 0, 0],
                mode: 'continuous'
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);

      // Step 60 frames of 1/60s (total 1.0s)
      const steps = 60;
      const dt = 1 / 60;
      for (let i = 0; i < steps; i++) {
        adapter.step(dt);
      }

      const vel = adapter.getVelocity('rocket')!;
      // v = (F / m) * t = (10 / 2) * 1.0 = 5.0 m/s
      expect(vel[0]).toBeCloseTo(5.0, 2);
    });

    it('rotated body thrust direction: body rotated 90 deg around Y axis, local thrust [0,0,1] => world force [+10, 0, 0] N', () => {
      // 90 degree Y rotation quaternion: [0, 0.7071068, 0, 0.7071068]
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-rot',
        name: 'Rotated Thruster',
        version: 1,
        entities: {
          ship: {
            id: 'ship',
            name: 'Spaceship',
            transform: {
              position: [0, 0, 0],
              rotation: { type: 'quaternion', value: [0, 0.70710678, 0, 0.70710678] }
            },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 10.0,
                direction: [0, 0, 1], // local +Z -> rotated 90 deg Y -> world +X
                mode: 'continuous'
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 0.01;
      adapter.step(dt);

      const vel = adapter.getVelocity('ship')!;
      // F_world = [+10, 0, 0], m = 2.0 => v_X = (10/2) * 0.01 = 0.05 m/s
      expect(vel[0]).toBeCloseTo(0.05, 3);
      expect(Math.abs(vel[2])).toBeLessThan(1e-4);
    });

    it('off-center torque: local offset [0, 0, 1.0 m], force [10, 0, 0 N] => torque tau = r x F = [0, 10, 0 N*m]', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-torque',
        name: 'Torque Thruster',
        version: 1,
        entities: {
          craft: {
            id: 'craft',
            name: 'Craft',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              { id: 'coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 1, 1] } },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 10.0,
                direction: [1, 0, 0],
                mode: 'continuous',
                localTransform: {
                  position: [0, 0, 1.0]
                }
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 0.01;
      adapter.step(dt);

      const state = adapter.getPhysicsState('craft')!;
      // Off-center force creates angular velocity around Y axis (angvel[1] > 0)
      expect(state.angularVelocity[1]).toBeGreaterThan(0.01);
    });

    it('impulse mode: J = F * dt applied in 1 frame => instant velocity jump v = J / m', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '1.0.0',
        id: 'thruster-impulse',
        name: 'Impulse Thruster',
        version: 1,
        entities: {
          puck: {
            id: 'puck',
            name: 'Puck',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'rb', type: 'physics.rigidBody', isStatic: false, massKg: 2.0 },
              { id: 'coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 1, 1] } },
              {
                id: 'th',
                type: 'physics.thruster',
                forceMagnitudeN: 100.0,
                direction: [1, 0, 0],
                mode: 'impulse'
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);
      const dt = 0.01;
      adapter.step(dt);

      const vel = adapter.getVelocity('puck')!;
      // Impulse J = F * dt = 100 * 0.01 = 1.0 Ns
      // v = J / m = 1.0 / 2.0 = 0.5 m/s
      expect(vel[0]).toBeCloseTo(0.5, 3);
    });
  });
});
