import { describe, expect, it } from 'vitest';
import { CanonicalWorldDocument, WorldDocumentAuthoringSchema } from '../document/schema';
import {
  normalizeWorldDocument,
  validateSemanticCompatibility,
  validateWorldDocument
} from '../document/pipeline';
import { CausalModelRuntime } from './CausalModelRuntime';
import { WorldRuntime } from './WorldRuntime';

function authoringWorld(): unknown {
  return {
    schemaVersion: '0.2.0',
    id: 'world.causal-contract',
    name: 'Causal Contract World',
    version: 1,
    entities: {
      'causal-lab': {
        id: 'causal-lab',
        name: 'Causal Lab',
        transform: {
          position: [0, 0, 0],
          rotation: { type: 'euler', order: 'XYZ', unit: 'rad', value: [0, 0, 0] }
        },
        capabilities: [
          {
            id: 'model',
            type: 'simulation.causalModel',
            title: 'Harmonic evidence',
            integrationStepSeconds: 0.01,
            parameters: [{
              id: 'frequency',
              label: 'Fundamental frequency',
              unit: 'Hz',
              value: 2,
              minimum: 0.5,
              maximum: 20,
              step: 0.5
            }],
            states: [{
              id: 'signal',
              label: 'Signal amplitude',
              unit: 'normalized amplitude',
              initialValue: 0,
              minimum: -2,
              maximum: 2
            }],
            relationships: [{
              id: 'harmonics',
              type: 'harmonic-sum',
              outputStateId: 'signal',
              frequencyInputId: 'frequency',
              harmonics: [
                { multiple: 1, amplitude: 1, phaseRadians: 0 },
                { multiple: 2, amplitude: 0.4, phaseRadians: 0 }
              ]
            }]
          },
          {
            id: 'graph',
            type: 'visual.graph',
            title: 'Waveform',
            xAxisLabel: 'time (s)',
            yAxisLabel: 'amplitude',
            historySeconds: 10,
            series: [{ stateId: 'signal', label: 'signal', color: '#22d3ee' }]
          },
          {
            id: 'audio',
            type: 'audio.oscillatorBank',
            label: 'Hear the spectrum',
            frequencyParameterId: 'frequency',
            outputGain: 0.05,
            harmonics: [
              { multiple: 1, amplitude: 1 },
              { multiple: 2, amplitude: 0.4 }
            ]
          }
        ]
      }
    },
    observables: [],
    installedModules: []
  };
}

function canonicalWorld(): CanonicalWorldDocument {
  const validated = validateWorldDocument(authoringWorld());
  validateSemanticCompatibility(validated);
  return normalizeWorldDocument(validated).document;
}

describe('simulation.causalModel capability contract', () => {
  it('normalizes the authoring transform and preserves typed causal capability data', () => {
    const validated = WorldDocumentAuthoringSchema.parse(authoringWorld());
    validateSemanticCompatibility(validated);
    const normalized = normalizeWorldDocument(validated);

    expect(normalized.document.entities['causal-lab'].transform.rotation.type).toBe('quaternion');
    expect(normalized.notices.some(notice => notice.operation === 'euler-to-quaternion')).toBe(true);
    expect(normalized.document.entities['causal-lab'].capabilities.map(capability => capability.type)).toEqual([
      'simulation.causalModel',
      'visual.graph',
      'audio.oscillatorBank'
    ]);
  });

  it('rejects undocumented ranges and broken graph/audio references', () => {
    const invalidRange = structuredClone(authoringWorld()) as any;
    invalidRange.entities['causal-lab'].capabilities[0].parameters[0].value = 200;
    expect(() => validateWorldDocument(invalidRange)).toThrow(/within its declared range/i);

    const invalidReferences = validateWorldDocument(authoringWorld());
    const graph = invalidReferences.entities['causal-lab'].capabilities.find(capability => capability.type === 'visual.graph');
    if (graph?.type === 'visual.graph') graph.series[0].stateId = 'missing-state';
    expect(() => validateSemanticCompatibility(invalidReferences)).toThrow(/unknown causal state/i);
  });

  it('projects a deterministic harmonic history and resets transient state', () => {
    const document = canonicalWorld();
    const adapter = new CausalModelRuntime();
    adapter.reconcile(document);
    adapter.step(0.2);

    const values = adapter.getValues('causal-lab', 'model');
    expect(values.frequency).toBe(2);
    expect(values.signal).not.toBe(0);
    expect(adapter.getHistory('causal-lab', 'model').length).toBeGreaterThan(2);

    adapter.reset();
    expect(adapter.getValues('causal-lab', 'model').signal).toBe(0);
    expect(adapter.getHistory('causal-lab', 'model')).toHaveLength(1);
  });

  it('reconciles parameter edits through command undo and redo without making runtime state authoritative', () => {
    const runtime = new WorldRuntime(canonicalWorld());
    const entity = runtime.document.entities['causal-lab'];
    const editedCapabilities = structuredClone(entity.capabilities);
    const model = editedCapabilities.find(capability => capability.type === 'simulation.causalModel');
    if (model?.type !== 'simulation.causalModel') throw new Error('fixture model missing');
    model.parameters[0].value = 8;

    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: 'causal-lab',
      patch: { capabilities: editedCapabilities }
    });
    expect(runtime.causalModels.getValues('causal-lab', 'model').frequency).toBe(8);

    runtime.commands.undo();
    expect(runtime.causalModels.getValues('causal-lab', 'model').frequency).toBe(2);

    runtime.commands.redo();
    expect(runtime.causalModels.getValues('causal-lab', 'model').frequency).toBe(8);
  });

  it('reconstructs from the canonical document and satisfies runtime projection parity', async () => {
    const document = canonicalWorld();
    const first = await WorldRuntime.create(structuredClone(document));
    const reconstructed = await WorldRuntime.create(structuredClone(first.document));

    expect(first.validateProjectionParity()).toEqual({ valid: true, errors: [] });
    expect(reconstructed.validateProjectionParity()).toEqual({ valid: true, errors: [] });
    expect(reconstructed.causalModels.getValues('causal-lab', 'model')).toEqual(
      first.causalModels.getValues('causal-lab', 'model')
    );

    first.physics?.dispose();
    reconstructed.physics?.dispose();
  });
});
