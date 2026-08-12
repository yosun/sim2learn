import { describe, expect, it } from 'vitest';
import {
  normalizeWorldDocument,
  validateSemanticCompatibility,
  validateWorldDocument
} from '../../core/document/pipeline';
import { CanonicalWorldDocumentSchema } from '../../core/document/schema';
import projectileWorld from './projectile-speed-comparison.world.json';

describe('projectile speed comparison world contract', () => {
  it('validates, normalizes, and preserves the controlled comparison variables', () => {
    const validated = validateWorldDocument(projectileWorld);
    expect(() => validateSemanticCompatibility(validated)).not.toThrow();
    const normalized = normalizeWorldDocument(validated).document;
    expect(CanonicalWorldDocumentSchema.parse(normalized)).toEqual(normalized);

    const slowBody = normalized.entities['slow-ball'].capabilities.find(capability => capability.type === 'physics.rigidBody');
    const fastBody = normalized.entities['fast-ball'].capabilities.find(capability => capability.type === 'physics.rigidBody');
    expect(slowBody?.type === 'physics.rigidBody' && slowBody.linearVelocity).toEqual([4, 0, 0]);
    expect(fastBody?.type === 'physics.rigidBody' && fastBody.linearVelocity).toEqual([8, 0, 0]);
    expect(normalized.entities['slow-ball'].transform?.position?.[1]).toBe(5);
    expect(normalized.entities['fast-ball'].transform?.position?.[1]).toBe(5);
    expect(normalized.entities['fast-ball'].transform?.position?.[0]).toBeGreaterThan(
      normalized.entities['slow-ball'].transform?.position?.[0] ?? 0
    );
  });

  it('rejects a dynamic comparison body if its explicit mass is removed', () => {
    const invalid = structuredClone(projectileWorld);
    const body = invalid.entities['fast-ball'].capabilities.find(capability => capability.type === 'physics.rigidBody');
    if (body?.type === 'physics.rigidBody') delete body.massKg;
    const validated = validateWorldDocument(invalid);
    expect(() => validateSemanticCompatibility(validated)).toThrow(/no valid massKg/);
  });
});
