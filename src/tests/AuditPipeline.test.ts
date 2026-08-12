import { describe, it, expect } from 'vitest';
import { WorldPlanner } from '../core/ai/WorldPlanner';
import { GenerativePipeline } from '../core/ai/GenerativePipeline';

const testPrompts = [
  // Original 3
  { group: 'Original', prompt: 'astronauts under the water' },
  { group: 'Original', prompt: 'feeling heavier on a big planet' },
  { group: 'Original', prompt: 'standing waves using jump ropes' },
  // Paraphrases
  { group: 'Paraphrase', prompt: 'What would happen to a suited human submerged in a dense liquid?' },
  { group: 'Paraphrase', prompt: 'Why would the same person weigh more somewhere with much stronger surface gravity?' },
  { group: 'Paraphrase', prompt: 'Show transverse resonance on a flexible cord fixed at one end and driven at the other.' },
  { group: 'Paraphrase', prompt: 'Can a person float beneath the surface instead of sinking?' },
  { group: 'Paraphrase', prompt: 'What changes if I tighten a vibrating rope?' },
  // Compositional
  { group: 'Compositional', prompt: 'An astronaut attached to a spring underwater.' },
  { group: 'Compositional', prompt: 'A jump rope experiment on a low-gravity moon.' },
  { group: 'Compositional', prompt: 'Compare standing waves in two ropes with different tension.' },
  { group: 'Compositional', prompt: 'Show buoyancy on a high-gravity planet.' },
  // Benchmark Prompt (XPRIZE Requirement)
  { group: 'Benchmark', prompt: 'Put a floating person in a dense liquid and tether them to the floor with something elastic.' }
];

describe('Pipeline Comprehensive Audit', () => {
  it('audits offline intent parser for all prompts and verifies SemanticDecomposition', () => {
    for (const item of testPrompts) {
      console.log(`\n==================================================`);
      console.log(`[${item.group.toUpperCase()}] "${item.prompt}"`);
      const plan = WorldPlanner.parseCompositionalIntent(item.prompt);
      
      // Verify SemanticDecomposition is attached
      expect(plan.semanticDecomposition).toBeDefined();
      expect(plan.semanticDecomposition?.actors.length).toBeGreaterThan(0);
      expect(plan.semanticDecomposition?.fields.length).toBeGreaterThan(0);

      console.log(`Phenomena: ${JSON.stringify(plan.phenomena)}`);
      console.log(`GravityVector: ${JSON.stringify(plan.gravityVector)}`);
      console.log(`Entities (${plan.entities.length}):`);
      for (const e of plan.entities) {
        console.log(`  * id: "${e.id}", name: "${e.name}", role: "${e.role}", shape: ${e.shape}, mass: ${e.massKg}`);
      }
      console.log(`Relationships (${plan.relationships.length}):`);
      for (const r of plan.relationships) {
        console.log(`  * ${r.sourceEntityId} -> ${r.targetEntityId} (${r.type}): ${JSON.stringify(r.parameters)}`);
      }
      console.log(`Variables: ${plan.manipulableVariables.map(v => `${v.id} (${v.name})`).join(', ')}`);
    }
  });

  it('verifies XPRIZE benchmark prompt produces compositional buoyancy + elastic tether without template ladders', () => {
    const benchmarkPrompt = 'Put a floating person in a dense liquid and tether them to the floor with something elastic.';
    const plan = WorldPlanner.parseCompositionalIntent(benchmarkPrompt);

    // 1. Assert SemanticDecomposition
    const decomp = plan.semanticDecomposition;
    expect(decomp).toBeDefined();

    // Check actor: person
    expect(decomp?.actors.some(a => a.kind === 'person')).toBe(true);

    // Check environment: dense fluid
    expect(decomp?.environments.some(e => e.kind === 'fluid' && e.densityKgM3 === 1200)).toBe(true);

    // Check field: buoyancy
    expect(decomp?.fields.some(f => f.kind === 'buoyancy')).toBe(true);

    // Check constraint: tether / spring
    expect(decomp?.constraints.some(c => c.kind === 'tether' || c.kind === 'spring')).toBe(true);

    // 2. Assert Compiled WorldPlan Realization
    // Check buoyancy force field with live formula
    const buoyancyRel = plan.relationships.find(r => r.type === 'force_field');
    expect(buoyancyRel).toBeDefined();
    const expr = (buoyancyRel?.parameters?.forceExpression as any)?.y;
    expect(expr).toContain('fluidDensity');
    expect(expr).toContain('displacedVolume');
    expect(expr).toContain('gravity_abs');

    // Check elastic spring tether connecting person to seabed/floor
    const springRel = plan.relationships.find(r => r.type === 'spring');
    expect(springRel).toBeDefined();
    expect(springRel?.targetEntityId).toBe('seabed');

    // Check manipulable variables include fluid density, displaced volume, astronaut mass, gravity, tether stiffness
    const varProperties = plan.manipulableVariables.map(v => v.property);
    expect(varProperties).toContain('fluidDensity');
    expect(varProperties).toContain('displacedVolume');
    expect(varProperties).toContain('massKg');
    expect(varProperties).toContain('stiffness');
  });

  it('audits API LLM generator if key is present', async () => {
    const apiKey = process.env.VITE_GEMINI_API_KEY;
    console.log(`API Key Present for LLM audit: ${!!apiKey}`);

    if (!apiKey) {
      console.log('Skipping LLM live API test because VITE_GEMINI_API_KEY is not in process.env');
      return;
    }

    for (const item of testPrompts.slice(3)) {
      console.log(`\n--------------------------------------------------`);
      console.log(`[LLM Test] "${item.prompt}"`);
      try {
        const result = await GenerativePipeline.generateWorld(item.prompt, apiKey);
        console.log(`Success: ${result.success}`);
        if (result.success && result.plan) {
          console.log(`Goal: ${result.plan.learningGoal}`);
          console.log(`Phenomena: ${JSON.stringify(result.plan.phenomena)}`);
          console.log(`Gravity: ${JSON.stringify(result.plan.gravityVector)}`);
          console.log(`Entities: ${result.plan.entities.map(e => `${e.id} (${e.role || e.name})`).join(', ')}`);
          console.log(`Relationships: ${result.plan.relationships.map(r => `${r.sourceEntityId}->${r.targetEntityId} (${r.type})`).join(', ')}`);
        } else {
          console.log(`Errors: ${result.errors?.join('; ')}`);
        }
      } catch (err: any) {
        console.log(`LLM Error: ${err?.message}`);
      }
    }
  });
});
