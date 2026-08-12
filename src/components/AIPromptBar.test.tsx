// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AIPromptBar } from './AIPromptBar';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { GeminiService, calculateReadingDurationMs } from '../core/ai/GeminiService';
import { useAppStore } from '../ui/store';
import skateboardWorld from '../worlds/skateboard-incline/skateboard.world.json';

describe('AIPromptBar Floating UI Component', () => {
  let runtime: WorldRuntime;

  beforeEach(() => {
    runtime = new WorldRuntime(structuredClone(skateboardWorld as any));
    useAppStore.setState({ activePanel: 'none' });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders input field, quick prompt chips, send button, and side panel toggle', () => {
    render(<AIPromptBar runtime={runtime} />);

    expect(screen.getByPlaceholderText(/Ask AI to modify simulation/i)).toBeDefined();
    expect(screen.getByTitle('Submit Prompt to Gemini AI')).toBeDefined();
    expect(screen.getByTitle('Toggle Full AI Creator Side Panel')).toBeDefined();

    // Check prompt chips
    expect(screen.getByText('✨ Paint Friction')).toBeDefined();
    expect(screen.getByText('🚀 Create Rocket World')).toBeDefined();
  });

  it('disables submit button when input is empty or whitespace', () => {
    render(<AIPromptBar runtime={runtime} />);
    const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI') as HTMLButtonElement;

    expect(submitBtn.disabled).toBe(true);

    const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '   ' } });
    expect(submitBtn.disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'Add kinetic energy' } });
    expect(submitBtn.disabled).toBe(false);
  });

  it('submits prompt when chip is clicked and dispatches valid command', async () => {
    const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');

    render(<AIPromptBar runtime={runtime} />);
    const chip = screen.getByText('✨ Paint Friction');

    fireEvent.click(chip);

    await waitFor(() => {
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/AI Action Applied/)).toBeDefined();
    });
  });

  it('handles world replacement when prompt produces a new canonical world document', async () => {
    const onWorldReplaceMock = vi.fn();

    render(<AIPromptBar runtime={runtime} onWorldReplace={onWorldReplaceMock} />);
    const rocketChip = screen.getByText('🚀 Create Rocket World');

    fireEvent.click(rocketChip);

    await waitFor(() => {
      expect(onWorldReplaceMock).toHaveBeenCalledTimes(1);
      const newRuntimeArg = onWorldReplaceMock.mock.calls[0][0];
      expect(newRuntimeArg.document.id).toBe('world.rocketLaunch');
      expect(screen.getByText('World Created Successfully')).toBeDefined();
    });
  });

  it('never reports a prose-only creation response as a created world', async () => {
    const onWorldReplaceMock = vi.fn();
    vi.spyOn(GeminiService, 'processUserPrompt').mockResolvedValueOnce({
      text: "I've created an orbital mechanics world with a satellite in a stable orbit."
    });

    render(<AIPromptBar runtime={runtime} onWorldReplace={onWorldReplaceMock} />);
    const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
    const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI');

    fireEvent.change(input, { target: { value: 'Create a world to understand orbital velocity' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText('World Creation Failed')).toBeDefined();
      expect(screen.getByText(/current world was left unchanged/i)).toBeDefined();
    });
    expect(onWorldReplaceMock).not.toHaveBeenCalled();
    expect(screen.queryByText('World Created Successfully')).toBeNull();
  });

  it('shows error toast banner when command validation fails', async () => {
    vi.spyOn(GeminiService, 'processUserPrompt').mockResolvedValueOnce({
      text: 'Here is an invalid command',
      command: {
        type: 'module.install',
        moduleId: 'nonexistent.module',
        moduleVersion: '1.0.0',
        bindings: {}
      }
    });

    render(<AIPromptBar runtime={runtime} />);
    const input = screen.getByPlaceholderText(/Ask AI to modify simulation/i);
    const submitBtn = screen.getByTitle('Submit Prompt to Gemini AI');

    fireEvent.change(input, { target: { value: 'install nonexistent module' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText('Command Validation Failed')).toBeDefined();
    });
  });

  it('toggles Zustand activePanel state when side panel bot button is clicked', () => {
    render(<AIPromptBar runtime={runtime} />);
    const toggleBtn = screen.getByTitle('Toggle Full AI Creator Side Panel');

    expect(useAppStore.getState().activePanel).toBe('none');

    fireEvent.click(toggleBtn);
    expect(useAppStore.getState().activePanel).toBe('ai');

    fireEvent.click(toggleBtn);
    expect(useAppStore.getState().activePanel).toBe('none');
  });

  it('dismisses toast notification when close button is clicked', async () => {
    render(<AIPromptBar runtime={runtime} />);
    const chip = screen.getByText('✨ Paint Friction');

    fireEvent.click(chip);

    await waitFor(() => {
      expect(screen.getByText(/AI Action Applied/)).toBeDefined();
    });

    const closeBtn = screen.getByLabelText('Close notification');
    fireEvent.click(closeBtn);

    expect(screen.queryByText(/AI Action Applied/)).toBeNull();
  });

  it('calculates dynamic reading duration based on word count', () => {
    expect(calculateReadingDurationMs('')).toBe(5000);
    expect(calculateReadingDurationMs('Short message')).toBe(5000);
    expect(calculateReadingDurationMs('A very long message with many words to read in the spatial notebook physics simulation application')).toBeGreaterThan(8000);
  });

  it('allows pinning and unpinning toast notification', async () => {
    render(<AIPromptBar runtime={runtime} />);
    const chip = screen.getByText('✨ Paint Friction');

    fireEvent.click(chip);

    await waitFor(() => {
      expect(screen.getByTitle('Pin notification (prevent auto-dismiss)')).toBeDefined();
    });

    const pinBtn = screen.getByTitle('Pin notification (prevent auto-dismiss)');
    fireEvent.click(pinBtn);

    expect(screen.getByText('Pinned')).toBeDefined();
    expect(screen.getByTitle('Unpin notification')).toBeDefined();
  });

  it('syncs user prompts and model responses to shared Zustand chatMessages store', async () => {
    useAppStore.setState({ chatMessages: [] });

    render(<AIPromptBar runtime={runtime} />);
    const chip = screen.getByText('✨ Paint Friction');

    fireEvent.click(chip);

    await waitFor(() => {
      const messages = useAppStore.getState().chatMessages;
      expect(messages.length).toBeGreaterThanOrEqual(2);
      expect(messages[0].role).toBe('user');
      expect(messages[0].content).toContain('paint surface friction');
      expect(messages[1].role).toBe('model');
    });
  });
});
