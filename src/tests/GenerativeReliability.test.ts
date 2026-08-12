import { describe, it, expect } from 'vitest';
import { GenerativePipeline } from '../core/ai/GenerativePipeline';
import { CapabilityGuard } from '../core/ai/CapabilityGuard';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { validateWorldDocument, validateSemanticCompatibility } from '../core/document/pipeline';

describe('Generative Reliability & Core Loop Test Suite', () => {

  const REGRESSION_PROMPTS = [
    { name: 'Orbital Velocity', prompt: 'Create a world to understand orbital velocity' },
    { name: 'Projectile Motion', prompt: 'Create a world to understand projectile motion' },
    { name: 'Pendulum Motion', prompt: 'Create a world to understand pendulum motion' },
    { name: 'Friction on Incline', prompt: 'Create a world to understand friction on an incline' },
    { name: 'Spring Oscillator', prompt: 'Create a world to understand spring oscillation' },
    { name: 'Buoyancy & Floating', prompt: 'Create a world to understand buoyancy and floating' },
    { name: 'Elastic Collisions', prompt: 'Create a world to understand elastic collisions' }
  ];

  const UNSEEN_COMPOSITIONAL_PROMPTS = [
    { name: 'Moon Orbiting Planet', prompt: 'Create a world where I can understand why a moon can orbit a planet without falling straight down.' },
    { name: 'Curved Track Gravity', prompt: 'Show me how changing gravity affects a ball rolling through a curved track.' },
    { name: 'Two Spring Masses Zero Gravity', prompt: 'Create two objects connected by a spring in zero gravity.' },
    { name: 'Heavy vs Light Object on Slope', prompt: 'Make a world where I can compare a heavy and light object sliding down the same slope.' },
    { name: 'Double Velocity Constant Mass', prompt: 'Create an experiment showing what happens when I double velocity but keep mass constant.' }
  ];

  describe('Category 1: Dynamic Capability Guard Authority', () => {
    it('dynamically derives supported capabilities from canonical Zod schemas', () => {
      const caps = CapabilityGuard.getSupportedCapabilityTypes();
      expect(caps).toContain('visual.mesh');
      expect(caps).toContain('physics.rigidBody');
      expect(caps).toContain('physics.collider');
      expect(caps).toContain('physics.spring');
      expect(caps).toContain('physics.forceField');
      expect(caps.length).toBeGreaterThan(10);
    });

    it('dynamically derives supported module IDs from ModuleRegistry', () => {
      const modules = CapabilityGuard.getSupportedModuleIds();
      expect(modules).toContain('lens.velocityVector');
      expect(modules).toContain('interaction.frictionPainting');
      expect(modules).toContain('physics.energy.kinetic');
    });
  });

  describe('Category 2: Regression Prompts Pipeline Verification', () => {
    for (const testCase of REGRESSION_PROMPTS) {
      it(`reliably plans, resolves, validates, executes, and verifies: ${testCase.name}`, async () => {
        const result = await GenerativePipeline.generateWorld(testCase.prompt);

        expect(result.success).toBe(true);
        expect(result.document).toBeDefined();
        expect(result.plan).toBeDefined();
        expect(result.resolvedPlan).toBeDefined();
        expect(result.evidence).toBeDefined();

        // 1. Capability Check & Resolution (Refinement 8)
        const capCheck = CapabilityGuard.validatePlanCapabilities(result.plan!);
        expect(capCheck.valid).toBe(true);
        expect(result.resolvedPlan?.resolvedEntities.length).toBeGreaterThan(0);

        // 2. Provenance Lineage Check (Refinement 10)
        expect(result.resolvedPlan?.provenance.learningGoal).toBeDefined();
        expect(result.resolvedPlan?.resolvedEntities[0].provenance.conceptualEntityId).toBeDefined();

        // 3. Document Pipeline Validation
        expect(() => validateWorldDocument(result.document!)).not.toThrow();
        expect(() => validateSemanticCompatibility(result.document!)).not.toThrow();

        // 4. Runtime Construction & Atomic Loading
        const runtime = await WorldRuntime.create(result.document!);
        expect(runtime).toBeDefined();
        expect(Object.keys(runtime.document.entities).length).toBeGreaterThan(0);

        // 5. Exposed Concept Parameters
        const vars = (runtime.document.metadata?.manipulableVariables as any[]) || [];
        expect(vars.length).toBeGreaterThan(0);

        // 6. Evidence-based Behavioral Inspection & Causal Perturbation Testing (Refinement 9)
        expect(result.evidence?.schemaValid).toBe(true);
        expect(result.evidence?.runtimeValid).toBe(true);
        expect(result.evidence?.expectations.length).toBeGreaterThan(0);
        expect(result.evidence?.expectations.every(e => e.passed)).toBe(true);
        expect(result.evidence?.causalProbes).toBeDefined();
        expect(result.evidence?.causalProbes?.length).toBeGreaterThan(0);
        expect(result.evidence?.causalProbes?.[0].effectDetected).toBe(true);
      });
    }
  });

  describe('Category 3: Unseen Compositional Prompts (Non-Template Open-Ended Planning)', () => {
    for (const testCase of UNSEEN_COMPOSITIONAL_PROMPTS) {
      it(`compositionally plans and generates working simulation for: "${testCase.prompt}"`, async () => {
        const result = await GenerativePipeline.generateWorld(testCase.prompt);

        expect(result.success).toBe(true);
        expect(result.document).toBeDefined();
        expect(result.plan?.learningGoal).toBeDefined();
        expect(result.resolvedPlan).toBeDefined();

        // Verify entities and relationships match the compositional intent
        expect(result.plan?.entities.length).toBeGreaterThan(0);
        expect(result.plan?.expectedBehaviors.length).toBeGreaterThan(0);

        // Verify evidence expectations passed and causal effect detected
        expect(result.evidence?.behaviorValid).toBe(true);
        expect(result.evidence?.expectations.every(e => e.passed)).toBe(true);
        expect(result.evidence?.causalProbes?.[0].effectDetected).toBe(true);
      });
    }
  });

  describe('Category 4: Structural & Behavioral Auto-Repair Loops', () => {
    it('automatically repairs structural Zod violations (e.g. missing rigidBody mass)', async () => {
      const rawDocWithMissingMass: any = {
        schemaVersion: '0.2.0',
        id: 'world.testRepair',
        name: 'Test Structural Repair',
        version: 1,
        entities: {
          'dynamic-box': {
            id: 'dynamic-box',
            name: 'Box',
            transform: { position: [0, 2, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'c-rb', type: 'physics.rigidBody', isStatic: false }, // missing massKg!
              { id: 'c-coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [1, 1, 1] } },
              { id: 'c-vis', type: 'visual.mesh', shape: { type: 'box', sizeMeters: [1, 1, 1] } }
            ]
          }
        }
      };

      const repaired = await import('../core/ai/AutoRepairLoop').then(m => m.AutoRepairLoop.repairStructuralErrors(rawDocWithMissingMass, ['Entity dynamic-box has a dynamic rigidBody but no valid massKg']));
      expect(repaired.entities['dynamic-box'].capabilities.find(c => c.type === 'physics.rigidBody')?.massKg).toBe(2.0);
    });
  });

});
