import { describe, it, expect, beforeEach } from 'vitest';
import { evaluatePhysicsExpression } from '../../core/physics/expressionEvaluator';
import { RapierPhysicsAdapter } from './RapierPhysicsAdapter';
import { CanonicalWorldDocument } from '../../core/document/schema';

describe('Universal Force Field Capability', () => {
  describe('evaluatePhysicsExpression', () => {
    const defaultCtx = {
      x: 0,
      y: 10,
      z: 0,
      vx: 0,
      vy: -20,
      vz: 0,
      speed: 20,
      mass: 5,
      m: 5,
      t: 2.5,
      fluidDensity: 1000,
      displacedVolume: 0.05,
      gravity_abs: 9.81
    };

    it('evaluates constant expressions correctly', () => {
      expect(evaluatePhysicsExpression('42', defaultCtx)).toBe(42);
      expect(evaluatePhysicsExpression('-15.5', defaultCtx)).toBe(-15.5);
    });

    it('evaluates buoyancy expression: fluidDensity * displacedVolume * gravity_abs', () => {
      // 1000 * 0.05 * 9.81 = 490.5
      expect(evaluatePhysicsExpression('fluidDensity * displacedVolume * gravity_abs', defaultCtx)).toBe(490.5);
    });

    it('evaluates linear drag expression: -0.5 * vy', () => {
      expect(evaluatePhysicsExpression('-0.5 * vy', defaultCtx)).toBe(10);
    });

    it('evaluates quadratic drag expression: -0.5 * 1.2 * vy * abs(vy)', () => {
      // vy = -20 => vy * abs(vy) = -400 => -0.5 * 1.2 * (-400) = 240
      expect(evaluatePhysicsExpression('-0.5 * 1.2 * vy * abs(vy)', defaultCtx)).toBe(240);
    });

    it('evaluates harmonic oscillator expression: -10 * y - 2 * vy', () => {
      // y = 10, vy = -20 => -10*10 - 2*(-20) = -100 + 40 = -60
      expect(evaluatePhysicsExpression('-10 * y - 2 * vy', defaultCtx)).toBe(-60);
    });

    it('returns 0 safely for syntax errors or invalid math', () => {
      expect(evaluatePhysicsExpression('invalid + syntax *', defaultCtx)).toBe(0);
      expect(evaluatePhysicsExpression('', defaultCtx)).toBe(0);
    });
  });

  describe('RapierPhysicsAdapter Force Field Step Integration', () => {
    let adapter: RapierPhysicsAdapter;

    beforeEach(async () => {
      adapter = new RapierPhysicsAdapter();
      await adapter.initialize();
    });

    it('applies quadratic air drag force field to falling body and converges towards terminal velocity', () => {
      const doc: CanonicalWorldDocument = {
        schemaVersion: '0.2.0',
        id: 'test-terminal-velocity',
        name: 'Terminal Velocity Test World',
        version: 1,
        regimeConfig: { type: 'macroscopic.mechanics', gravity: [0, -9.81, 0] } as any,
        entities: {
          'falling-object': {
            id: 'falling-object',
            name: 'Falling Mass',
            transform: { position: [0, 500, 0] },
            capabilities: [
              { id: 'rb1', type: 'physics.rigidBody', isStatic: false, massKg: 10 },
              { id: 'coll1', type: 'physics.collider', shape: { type: 'sphere', radiusMeters: 0.5 } },
              {
                id: 'drag1',
                type: 'physics.forceField',
                targetEntityId: 'falling-object',
                forceExpression: {
                  x: '0',
                  // Quadratic drag force upward: F_drag = c * vy^2
                  // Terminal velocity where mg = c * v_term^2
                  // m=10, g=9.81 => mg = 98.1. If c = 0.5 => v_term = sqrt(98.1 / 0.5) ≈ 14.0 m/s
                  y: '-0.5 * vy * abs(vy)',
                  z: '0'
                }
              }
            ]
          }
        }
      };

      adapter.reconcile(doc);

      // Step simulation for 600 frames (10 seconds)
      for (let i = 0; i < 600; i++) {
        adapter.step(1 / 60);
      }

      const vel = adapter.getVelocity('falling-object');
      expect(vel).toBeDefined();

      const finalVy = vel![1];

      // Terminal velocity should be negative (downward), close to -14.0 m/s
      expect(finalVy).toBeLessThan(0);
      expect(Math.abs(finalVy)).toBeCloseTo(14.0, 0.5);
    });
  });
});
