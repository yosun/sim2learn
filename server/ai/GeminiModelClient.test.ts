// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { structuredOutputContractFor } from './GeminiModelClient';
import { WorldActionResponseSchema } from '../../src/core/ai/intelligenceSchemas';

describe('structured Gemini output contracts', () => {
  it('keeps discriminated unions out of Gemini responseJsonSchema while retaining the full Zod contract', () => {
    const contract = structuredOutputContractFor(WorldActionResponseSchema);

    expect(JSON.stringify(contract.promptSchema)).toContain('oneOf');
    expect(contract.mode).toBe('json-mode-zod-validated');
    expect(contract.providerSchema).toBeUndefined();
  });

  it('uses Gemini responseJsonSchema for a small non-union object contract', () => {
    const contract = structuredOutputContractFor(z.object({ answer: z.string().min(1) }));

    expect(contract.mode).toBe('provider-constrained');
    expect(contract.providerSchema).toEqual(expect.objectContaining({ type: 'object' }));
  });
});
