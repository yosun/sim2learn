// @vitest-environment jsdom
import { describe, it } from 'vitest';
import { WorldPlanner } from '../core/ai/WorldPlanner';
import { CapabilityResolver } from '../core/ai/CapabilityResolver';
import { WorldBuilder } from '../core/ai/WorldBuilder';

describe('Semantic Collapse Audit', () => {
  const AUDIT_PROMPTS = [
    { name: '1. Known Good Case', prompt: 'Why can I jump higher on a tiny planet?' },
    { name: '2. Underwater Astronauts', prompt: 'astronauts under the water' },
    { name: '3. Heavy on Big Planet', prompt: 'why do i feel heavier on a big planet?' },
    { name: '4. Standing Waves Jump Rope', prompt: 'standing waves using jump ropes' }
  ];

  for (const item of AUDIT_PROMPTS) {
    it(`audits: "${item.prompt}"`, () => {
      console.log(`\n==========================================================`);
      console.log(`AUDIT FOR: "${item.prompt}" (${item.name})`);
      console.log(`==========================================================`);

      // 1. WorldPlan
      const plan = WorldPlanner.parseCompositionalIntent(item.prompt);
      console.log(`--- [STAGE 1: WorldPlan] ---`);
      console.log(`Raw Prompt: "${plan.prompt}"`);
      console.log(`Learning Goal: "${plan.learningGoal}"`);
      console.log(`Phenomena:`, plan.phenomena);
      console.log(`Entities (${plan.entities.length}):`, plan.entities.map(e => ({
        id: e.id,
        name: e.name,
        role: e.role,
        shape: e.shape,
        sizeMeters: e.sizeMeters,
        color: e.color,
        capabilities: e.capabilities
      })));
      console.log(`Relationships (${plan.relationships.length}):`, plan.relationships);
      console.log(`Required Capabilities:`, plan.requiredCapabilities);
      console.log(`Manipulable Variables:`, plan.manipulableVariables);
      console.log(`Expected Behaviors:`, plan.expectedBehaviors);
      console.log(`Measurable Observables:`, plan.measurableObservables);

      // 2. ResolvedWorldPlan
      const resolvedPlan = CapabilityResolver.resolvePlan(plan);
      console.log(`\n--- [STAGE 2: ResolvedWorldPlan] ---`);
      console.log(`Resolved Entities (${resolvedPlan.resolvedEntities.length}):`, resolvedPlan.resolvedEntities.map(re => ({
        conceptualId: re.conceptualId,
        runtimeId: re.runtimeId,
        primitive: re.primitive,
        semanticRole: re.semanticRole,
        sizeMeters: re.sizeMeters,
        color: re.color,
        capabilities: (re.resolvedCapabilities || []).map((rc: any) => rc.capability.type)
      })));

      // 3. WorldBuilder -> Document & WorldCommand[]
      const { document, commands } = WorldBuilder.buildWorldFromResolvedPlan(resolvedPlan);
      console.log(`\n--- [STAGE 3: WorldBuilder & Commands] ---`);
      console.log(`World ID: ${document.id}, Name: "${document.name}"`);
      console.log(`Commands Count: ${commands.length}`);
      console.log(`Final Document Entities:`, Object.values(document.entities).map(e => ({
        id: e.id,
        name: e.name,
        capabilities: e.capabilities.map(c => c.type),
        meshShape: e.capabilities.find(c => c.type === 'visual.mesh')?.shape,
        meshColor: e.capabilities.find(c => c.type === 'visual.mesh')?.color
      })));
    });
  }
});
