import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GeminiService } from './GeminiService';
import { CanonicalWorldDocumentSchema } from '../document/schema';
import skateboardWorld from '../../worlds/skateboard-incline/skateboard.world.json';

describe('GeminiService Adversarial & Edge-Case Stress Testing', () => {
  let mockDocument: any;

  beforeEach(() => {
    mockDocument = structuredClone(skateboardWorld as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as any).GEMINI_API_KEY;
    if (typeof window !== 'undefined') {
      delete (window as any).GEMINI_API_KEY;
    }
  });

  describe('Category A: Input Validation & Boundary Conditions (Bug Reproductions)', () => {
    it('REPRODUCED BUG 1: empty history array throws unhandled TypeError', async () => {
      await expect(GeminiService.processUserPrompt([], mockDocument)).rejects.toThrow(
        "Cannot read properties of undefined (reading 'content')"
      );
    });

    it('REPRODUCED BUG 2: history entry with undefined content throws unhandled TypeError', async () => {
      await expect(
        GeminiService.processUserPrompt([{ role: 'user', content: undefined as any }], mockDocument)
      ).rejects.toThrow("Cannot read properties of undefined (reading 'toLowerCase')");
    });

    it('REPRODUCED BUG 3: document with missing entities property throws unhandled TypeError', async () => {
      const docWithoutEntities = structuredClone(mockDocument);
      delete docWithoutEntities.entities;

      await expect(
        GeminiService.processUserPrompt(
          [{ role: 'user', content: 'make skateboard heavier' }],
          docWithoutEntities
        )
      ).rejects.toThrow('Cannot convert undefined or null to object');
    });

    it('handles whitespace-only and blank prompts without crashing', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: '   \n\t  ' }],
        mockDocument
      );
      expect(res).toBeDefined();
      expect(typeof res.text).toBe('string');
    });

    it('handles extremely long prompt strings (~90KB) without crashing', async () => {
      const longPrompt = 'add thruster cart '.repeat(5000);
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: longPrompt }],
        mockDocument
      );
      expect(res).toBeDefined();
    });

    it('handles prompts with special regex characters and unicode emojis', async () => {
      const prompt = '🚀 create rocket world .*+?^${}()|[\\]\\\\ 🛹';
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: prompt }],
        mockDocument
      );
      expect(res).toBeDefined();
      expect(res.newWorldDocument).toBeDefined();
    });

    it('handles uppercase and mixed-case keyword prompts', async () => {
      const res1 = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'CREATE A ROCKET WORLD' }],
        mockDocument
      );
      expect(res1.newWorldDocument).toBeDefined();

      const res2 = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'BuIlD A lUnAr LaNdEr' }],
        mockDocument
      );
      expect(res2.newWorldDocument).toBeDefined();

      const res3 = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'MAKE SKATEBOARD HEAVIER' }],
        mockDocument
      );
      expect(res3.command?.type).toBe('entity.update');
    });
  });

  describe('Category B: Fallback Intent Parsing Edge Cases', () => {
    it('handles fallback entity update when document has NO entities', async () => {
      const emptyEntitiesDoc = structuredClone(mockDocument);
      emptyEntitiesDoc.entities = {};

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'make skateboard heavier' }],
        emptyEntitiesDoc
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.update');
      if (res.command && res.command.type === 'entity.update') {
        expect(res.command.entityId).toBe('skateboard-1'); // fallback default ID
      }
    });

    it('handles module uninstall request when document has empty installedModules array', async () => {
      const noModulesDoc = structuredClone(mockDocument);
      noModulesDoc.installedModules = [];

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'uninstall kinetic energy' }],
        noModulesDoc
      );

      expect(res.text).toBe('No active user modules match that request to turn off.');
      expect(res.command).toBeUndefined();
    });

    it('handles module uninstall request when document has undefined installedModules', async () => {
      const undefinedModulesDoc = structuredClone(mockDocument);
      delete undefinedModulesDoc.installedModules;

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'remove friction painter' }],
        undefinedModulesDoc
      );

      expect(res.text).toBe('No active user modules match that request to turn off.');
      expect(res.command).toBeUndefined();
    });

    it('verifies generated rocket world document passes full Zod schema validation', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'build a rocket' }],
        mockDocument
      );
      expect(res.newWorldDocument).toBeDefined();
      const parseResult = CanonicalWorldDocumentSchema.safeParse(res.newWorldDocument);
      expect(parseResult.success).toBe(true);
    });

    it('verifies generated lunar lander world document passes full Zod schema validation', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'moon lander world' }],
        mockDocument
      );
      expect(res.newWorldDocument).toBeDefined();
      const parseResult = CanonicalWorldDocumentSchema.safeParse(res.newWorldDocument);
      expect(parseResult.success).toBe(true);
    });
  });

  describe('Category C: Malformed API Responses & Mocked Network Rejections', () => {
    beforeEach(() => {
      (globalThis as any).GEMINI_API_KEY = 'test-api-key-123';
    });

    it('handles truncated/malformed JSON in world_document block gracefully', async () => {
      const malformedText = `Here is the world:\n\`\`\`json world_document\n{\n  "schemaVersion": "0.2.0",\n  "id": "world.broken",\n  "entities": { ... truncated invalid json\n\`\`\``;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: malformedText }] } }]
        })
      } as unknown as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'create custom world' }],
        mockDocument
      );

      expect(res.newWorldDocument).toBeDefined();
      expect(res.text).not.toBe(malformedText);
      expect(CanonicalWorldDocumentSchema.safeParse(res.newWorldDocument).success).toBe(true);
    });

    it('does not execute invalid JSON from an obsolete text-block response', async () => {
      const malformedCmdText = `Command details:\n\`\`\`json world_command\n{ type: "entity.create", invalidSyntax: true, }\n\`\`\``;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: malformedCmdText }] } }]
        })
      } as unknown as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'do command' }],
        mockDocument
      );

      expect(res.command).toBeUndefined();
      expect(res.text).not.toContain('invalidSyntax');
      expect(res.usedFallback).toBe(true);
    });

    it('rejects API command JSON that violates Zod schema (e.g. invalid command type)', async () => {
      const invalidSchemaCmd = {
        type: 'invalid.action.type',
        target: 'something'
      };
      const responseText = `Here is command:\n\`\`\`json world_command\n${JSON.stringify(invalidSchemaCmd)}\n\`\`\``;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: responseText }] } }]
        })
      } as unknown as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'run command' }],
        mockDocument
      );

      expect(res.command).toBeUndefined();
    });

    it('handles fetch response where res.json() throws SyntaxError (non-JSON server output)', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON at position 0');
        }
      } as unknown as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'show velocity vector' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('module.install');
    });

    it('handles fetch throwing network rejection (e.g. offline/DNS failure)', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add thruster cart' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
    });

    it('handles API response with empty candidates array', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [] })
      } as unknown as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'install friction painter' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('module.install');
    });
  });

  describe('Category D: Security & Prompt Injection Stress Testing', () => {
    it('safely handles prompt containing HTML/Script injection tags without evaluating code', async () => {
      const xssPrompt = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: xssPrompt }],
        mockDocument
      );

      expect(res).toBeDefined();
      expect(typeof res.text).toBe('string');
      expect(res.newWorldDocument).toBeUndefined();
    });

    it('does not admit script-bearing entities from an obsolete text-block response', async () => {
      (globalThis as any).GEMINI_API_KEY = 'test-api-key-123';

      const xssEntityCmd = {
        type: 'entity.create',
        entity: {
          id: 'xss-entity',
          name: '<script>alert("injected")</script>',
          transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
          capabilities: []
        }
      };

      const responseText = `\`\`\`json world_command\n${JSON.stringify(xssEntityCmd)}\n\`\`\``;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: responseText }] } }]
        })
      } as unknown as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add entity' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command && res.command.type === 'entity.create') {
        expect(res.command.entity.name).not.toContain('<script>');
      }
    });

    it('prevents prototype pollution injection via JSON parse in API response', async () => {
      (globalThis as any).GEMINI_API_KEY = 'test-api-key-123';

      const pollutionPayload = `\`\`\`json world_command\n{ "__proto__": { "polluted": true }, "type": "entity.update", "entityId": "skateboard-1", "patch": { "massKg": 10 } }\n\`\`\``;

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: pollutionPayload }] } }]
        })
      } as unknown as Response);

      await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'update' }],
        mockDocument
      );

      expect((Object.prototype as any).polluted).toBeUndefined();
    });
  });
});
