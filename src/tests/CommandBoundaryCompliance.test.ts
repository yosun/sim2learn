import { describe, it, expect, beforeEach } from 'vitest';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { WorldCommandSchema } from '../core/commands/schema';
import { GeminiService } from '../core/ai/GeminiService';
import skateboardWorld from '../worlds/skateboard-incline/skateboard.world.json';

describe('Command Boundary & Prompt Compliance Contracts', () => {
  let runtime: WorldRuntime;

  beforeEach(() => {
    runtime = new WorldRuntime(structuredClone(skateboardWorld as any));
  });

  it('strictly validates canonical Zod commands before preview or dispatch', () => {
    const validCommand = {
      type: 'module.install' as const,
      moduleId: 'physics.energy.kinetic',
      moduleVersion: '1.0.0',
      bindings: { target: 'skateboard-1' }
    };

    const parseResult = WorldCommandSchema.safeParse(validCommand);
    expect(parseResult.success).toBe(true);

    const preview = runtime.previewCommand(validCommand);
    expect(preview.valid).toBe(true);
  });

  it('rejects malformed user or AI commands lacking required schema fields', () => {
    const malformedCommand = {
      type: 'module.install',
      // Missing moduleId and moduleVersion
      bindings: { target: 'skateboard-1' }
    };

    const parseResult = WorldCommandSchema.safeParse(malformedCommand);
    expect(parseResult.success).toBe(false);

    const preview = runtime.previewCommand(malformedCommand as any);
    expect(preview.valid).toBe(false);
    expect(preview.conflicts[0]).toContain('Command failed schema validation');

    expect(() => runtime.dispatchCommand(malformedCommand as any)).toThrowError(
      /Command failed schema validation/
    );
  });

  it('rejects raw JS code injection attempts in command parameters', () => {
    const maliciousCommand = {
      type: 'unknown.type',
      scriptPayload: '<script>alert("hacked")</script>'
    };

    const parseResult = WorldCommandSchema.safeParse(maliciousCommand);
    expect(parseResult.success).toBe(false);
  });

  it('ensures GeminiService fallback intent parser generates canonical Zod compliant commands', async () => {
    const res = await GeminiService.processUserPrompt(
      [{ role: 'user', content: 'Track kinetic energy on skateboard' }],
      runtime.document
    );

    expect(res.command).toBeDefined();
    if (res.command) {
      const validation = WorldCommandSchema.safeParse(res.command);
      expect(validation.success).toBe(true);
    }
  });
});
