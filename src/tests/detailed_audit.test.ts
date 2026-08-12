import fs from 'fs';
import path from 'path';
import os from 'os';
import { describe, it } from 'vitest';
import { WorldPlanner } from '../core/ai/WorldPlanner';

const testPrompts = [
  // Original 3
  { id: 'O1', group: 'Original', prompt: 'astronauts under the water' },
  { id: 'O2', group: 'Original', prompt: 'feeling heavier on a big planet' },
  { id: 'O3', group: 'Original', prompt: 'standing waves using jump ropes' },
  // Paraphrases
  { id: 'P1', group: 'Paraphrase', prompt: 'What would happen to a suited human submerged in a dense liquid?' },
  { id: 'P2', group: 'Paraphrase', prompt: 'Why would the same person weigh more somewhere with much stronger surface gravity?' },
  { id: 'P3', group: 'Paraphrase', prompt: 'Show transverse resonance on a flexible cord fixed at one end and driven at the other.' },
  { id: 'P4', group: 'Paraphrase', prompt: 'Can a person float beneath the surface instead of sinking?' },
  { id: 'P5', group: 'Paraphrase', prompt: 'What changes if I tighten a vibrating rope?' },
  // Compositional
  { id: 'C1', group: 'Compositional', prompt: 'An astronaut attached to a spring underwater.' },
  { id: 'C2', group: 'Compositional', prompt: 'A jump rope experiment on a low-gravity moon.' },
  { id: 'C3', group: 'Compositional', prompt: 'Compare standing waves in two ropes with different tension.' },
  { id: 'C4', group: 'Compositional', prompt: 'Show buoyancy on a high-gravity planet.' }
];

describe('Detailed Audit Generator', () => {
  it('generates audit_results.json', () => {
    const results = [];

    for (const item of testPrompts) {
      const plan = WorldPlanner.parseCompositionalIntent(item.prompt);

      results.push({
        id: item.id,
        group: item.group,
        prompt: item.prompt,
        learningGoal: plan.learningGoal,
        phenomena: plan.phenomena,
        gravityVector: plan.gravityVector,
        entitiesCount: plan.entities.length,
        entities: plan.entities.map(e => ({
          id: e.id,
          name: e.name,
          role: e.role,
          shape: e.shape,
          massKg: e.massKg,
          initialPosition: e.initialPosition,
          capabilities: e.capabilities
        })),
        relationshipsCount: plan.relationships.length,
        relationships: plan.relationships.map(r => ({
          source: r.sourceEntityId,
          target: r.targetEntityId,
          type: r.type,
          parameters: r.parameters
        })),
        manipulableVariables: plan.manipulableVariables.map(v => ({
          id: v.id,
          name: v.name,
          targetEntityId: v.targetEntityId,
          property: v.property,
          min: v.min,
          max: v.max,
          initialValue: v.initialValue
        })),
        expectedBehaviors: plan.expectedBehaviors,
        measurableObservables: plan.measurableObservables
      });
    }

    const outputPath = path.join(os.tmpdir(), 'audit_results.json');
    fs.writeFileSync(outputPath, JSON.stringify(results, null, 2));
    console.log(`Saved detailed audit results to ${outputPath}`);
  });
});
