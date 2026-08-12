// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AIPromptBar } from '../components/AIPromptBar';
import { WorldRuntime, replaceWorld } from '../core/runtime/WorldRuntime';
import { GeminiService } from '../core/ai/GeminiService';
import { useAppStore } from '../ui/store';
import skateboardWorld from '../worlds/skateboard-incline/skateboard.world.json';

describe('M1 Adversarial Stress Test Suite: Atomic World Replacement & AIPromptBar', () => {
  let activeRuntime: WorldRuntime;

  beforeEach(async () => {
    // Create a pristine valid WorldRuntime instance for testing
    const loadRes = await replaceWorld(structuredClone(skateboardWorld as any));
    expect(loadRes.success).toBe(true);
    expect(loadRes.runtime).toBeDefined();
    activeRuntime = loadRes.runtime!;
    useAppStore.setState({ activePanel: 'none' });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ==========================================
  // SECTION 1: ATOMIC WORLD REPLACEMENT (replaceWorld) RECOVERY
  // ==========================================

  describe('Atomic replaceWorld() Failure Recovery & Runtime Preservation', () => {
    it('preserves active runtime 100% intact when raw input is null, undefined, string, or primitive', async () => {
      const initialDocId = activeRuntime.document.id;
      const initialPhysics = activeRuntime.physics;

      const badInputs = [null, undefined, "not a document", 12345, true, [], {}];

      for (const badInput of badInputs) {
        const result = await replaceWorld(badInput);
        expect(result.success).toBe(false);
        expect(result.runtime).toBeUndefined();
        expect(result.errors).toBeDefined();
        expect(result.errors!.length).toBeGreaterThan(0);
      }

      // Verify active runtime state is completely preserved
      expect(activeRuntime.document.id).toBe(initialDocId);
      expect(activeRuntime.physics).toBe(initialPhysics);
      expect(activeRuntime.document.entities['skateboard-1']).toBeDefined();
    });

    it('preserves active runtime intact when document fails Zod schema validation (missing schemaVersion)', async () => {
      const invalidDoc = structuredClone(skateboardWorld) as any;
      delete invalidDoc.schemaVersion; // Violates canonical Zod schema

      const result = await replaceWorld(invalidDoc);
      expect(result.success).toBe(false);
      expect(result.errors?.[0]).toContain('schemaVersion');

      // Verify active runtime remains functional
      expect(activeRuntime.document.schemaVersion).toBe('0.2.0');
      // Test active runtime can still step physics
      expect(() => activeRuntime.step(1 / 60)).not.toThrow();
    });

    it('preserves active runtime intact when entity contains ambiguous unlabelled rotation array', async () => {
      const initialRot = structuredClone(activeRuntime.document.entities['skateboard-1']!.transform?.rotation);

      const invalidDoc = structuredClone(skateboardWorld) as any;
      // Violate Invariant 7: Ambiguous rotations (unlabelled array instead of quaternion object)
      invalidDoc.entities['skateboard-1'].transform.rotation = [0, 0, 0];

      const result = await replaceWorld(invalidDoc);
      expect(result.success).toBe(false);
      expect(result.errors!.length).toBeGreaterThan(0);

      // Active runtime must remain uncorrupted
      const activeRot = activeRuntime.document.entities['skateboard-1']!.transform?.rotation;
      expect(activeRot).toEqual(initialRot);
    });

    it('preserves active runtime intact when document contains invalid capability data', async () => {
      const invalidDoc = structuredClone(skateboardWorld) as any;
      invalidDoc.entities['skateboard-1'].capabilities.push({
        id: 'bad-cap',
        type: 'invalid.capability.type',
        unknownField: 999
      });

      const result = await replaceWorld(invalidDoc);
      expect(result.success).toBe(false);

      // Active runtime capability array must not have bad-cap
      const activeCaps = activeRuntime.document.entities['skateboard-1'].capabilities;
      expect(activeCaps.some((c: any) => c.id === 'bad-cap')).toBe(false);
    });

    it('cleans up candidate runtime and leaves active runtime untouched if projection parity fails', async () => {
      const invalidDoc = structuredClone(skateboardWorld) as any;

      const expectedErrorMessage = 'Simulated Projection Parity Error: Entity missing rigid body projection';

      // Mock create so candidate fails parity validation
      const realCreate = WorldRuntime.create;
      vi.spyOn(WorldRuntime, 'create').mockImplementationOnce(async (doc) => {
        const candidate = await realCreate(doc);
        vi.spyOn(candidate, 'validateProjectionParity').mockReturnValueOnce({
          valid: false,
          errors: [expectedErrorMessage]
        });
        return candidate;
      });

      const result = await replaceWorld(invalidDoc);
      expect(result.success).toBe(false);
      expect(result.errors).toEqual([expectedErrorMessage]);

      // Active runtime untouched
      expect(activeRuntime.document.id).toBe('world.skateboardIncline');
    });

    it('handles 50 rapid sequential invalid replaceWorld calls without state corruption', async () => {
      const invalidDoc = { invalid: true };

      const promises = [];
      for (let i = 0; i < 50; i++) {
        promises.push(replaceWorld(invalidDoc));
      }

      const results = await Promise.all(promises);
      results.forEach(res => {
        expect(res.success).toBe(false);
      });

      // Active runtime still 100% operational
      expect(activeRuntime.document.id).toBe('world.skateboardIncline');
      expect(() => activeRuntime.dispatchCommand({
        type: 'parameter.set',
        observableId: 'skateboard-1.mass',
        value: 4.0
      })).not.toThrow();
    });
  });

  // ==========================================
  // SECTION 2: AIPromptBar UI COMPONENT ADVERSARIAL STRESS TESTS
  // ==========================================

  describe('AIPromptBar UI Stress & Error Recovery', () => {
    it('shows error toast banner and preserves active runtime when AI returns invalid Zod world document', async () => {
      const onWorldReplace = vi.fn();
      
      const invalidWorldDoc = structuredClone(skateboardWorld) as any;
      delete invalidWorldDoc.schemaVersion; // Causes Zod validation failure

      vi.spyOn(GeminiService, 'processUserPrompt').mockResolvedValueOnce({
        text: 'Here is your new world',
        newWorldDocument: invalidWorldDoc
      });

      render(<AIPromptBar runtime={activeRuntime} onWorldReplace={onWorldReplace} />);

      const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
      const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI');

      fireEvent.change(input, { target: { value: 'Create broken world' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('World Replacement Failed')).toBeDefined();
        expect(screen.getByText('The AI-generated world definition contains invalid properties or structure.')).toBeDefined();
      });

      // Crucial invariant check: onWorldReplace MUST NOT be called with invalid runtime
      expect(onWorldReplace).not.toHaveBeenCalled();

      // Input should be re-enabled after generation completes
      expect((submitBtn as HTMLButtonElement).disabled).toBe(true); // Empty input disabled
      expect(screen.queryByText('Loading New World...')).toBeNull();
    });

    it('shows error toast banner when AI returns invalid Zod command', async () => {
      vi.spyOn(GeminiService, 'processUserPrompt').mockResolvedValueOnce({
        text: 'Here is an invalid command',
        command: {
          type: 'invalid.command.type'
        } as any
      });

      render(<AIPromptBar runtime={activeRuntime} />);

      const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
      const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI');

      fireEvent.change(input, { target: { value: 'Do invalid thing' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('Command Validation Failed')).toBeDefined();
      });
    });

    it('shows error toast when AI returns command for non-existent module', async () => {
      vi.spyOn(GeminiService, 'processUserPrompt').mockResolvedValueOnce({
        text: 'Installing fake module',
        command: {
          type: 'module.install',
          moduleId: 'module.does.not.exist',
          moduleVersion: '1.0.0',
          bindings: {}
        }
      });

      render(<AIPromptBar runtime={activeRuntime} />);

      const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
      const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI');

      fireEvent.change(input, { target: { value: 'Install unknown module' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('Command Validation Failed')).toBeDefined();
        expect(screen.getByText('Module module.does.not.exist not found')).toBeDefined();
      });
    });

    it('handles unexpected exceptions thrown by GeminiService (e.g. network failure / API throw)', async () => {
      vi.spyOn(GeminiService, 'processUserPrompt').mockRejectedValueOnce(new Error('Network error 500: Gemini service unreachable'));

      render(<AIPromptBar runtime={activeRuntime} />);

      const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
      const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI');

      fireEvent.change(input, { target: { value: 'Trigger network crash' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('AI Generation Error')).toBeDefined();
        expect(screen.getByText('Network error 500: Gemini service unreachable')).toBeDefined();
      });

      // Verify UI resets to non-generating state
      expect(screen.queryByRole('progressbar')).toBeNull();
    });

    it('safely handles extreme inputs (10k chars, HTML tags, special symbols) without UI crash', async () => {
      const extremePrompt = '<script>alert("xss")</script> ' + 'A'.repeat(10000) + ' 🚀 💥 <span>Test</span>';

      vi.spyOn(GeminiService, 'processUserPrompt').mockResolvedValueOnce({
        text: 'Handled extreme prompt safely.'
      });

      render(<AIPromptBar runtime={activeRuntime} />);

      const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
      fireEvent.change(input, { target: { value: extremePrompt } });
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

      await waitFor(() => {
        expect(screen.getByText('Gemini AI Assistant')).toBeDefined();
        expect(screen.getByText('Handled extreme prompt safely.')).toBeDefined();
      });
    });

    it('prevents double submission during pending generation', async () => {
      let resolvePrompt: (val: any) => void;
      const promptPromise = new Promise((resolve) => {
        resolvePrompt = resolve;
      });

      const processSpy = vi.spyOn(GeminiService, 'processUserPrompt').mockImplementation(() => promptPromise as any);

      render(<AIPromptBar runtime={activeRuntime} />);

      const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
      const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI');

      fireEvent.change(input, { target: { value: 'Slow query' } });
      fireEvent.click(submitBtn);

      // Attempt second submission while generating
      fireEvent.click(submitBtn);
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(processSpy).toHaveBeenCalledTimes(1);

      // Resolve pending call
      resolvePrompt!({ text: 'Done' });

      await waitFor(() => {
        expect(screen.getByText('Done')).toBeDefined();
      });
    });
  });

  // ==========================================
  // SECTION 3: COMMAND DISPATCH & RUNTIME COMPLIANCE
  // ==========================================

  describe('Command Dispatch Boundary Robustness', () => {
    it('dispatches valid commands and records undo inverse in CommandBus', () => {
      const command = {
        type: 'module.install' as const,
        moduleId: 'physics.energy.kinetic',
        moduleVersion: '1.0.0',
        bindings: { target: 'skateboard-1' },
        bindingMode: 'explicit' as const
      };

      const preview = activeRuntime.previewCommand(command);
      expect(preview.valid).toBe(true);

      expect(() => activeRuntime.dispatchCommand(command)).not.toThrow();

      // Verify module installed in document
      expect(activeRuntime.document.installedModules?.some(m => m.moduleId === 'physics.energy.kinetic')).toBe(true);

      // Verify undo functionality works via CommandBus
      expect(activeRuntime.commands.getHistoryIndex()).toBeGreaterThanOrEqual(0);
      activeRuntime.commands.undo();

      // Verify module uninstalled after undo
      expect(activeRuntime.document.installedModules?.some(m => m.moduleId === 'physics.energy.kinetic')).toBe(false);
    });

    it('throws explicit error when dispatching invalid command directly to WorldRuntime', () => {
      const invalidCommand = {
        type: 'unknown.command.type'
      };

      expect(() => activeRuntime.dispatchCommand(invalidCommand as any)).toThrow(/Command failed schema validation/);
    });
  });
});
