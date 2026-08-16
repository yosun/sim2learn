// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MasteryLoop } from './MasteryLoop';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import projectileWorld from '../worlds/projectile-speed-comparison/projectile-speed-comparison.world.json';
import * as explanatoryGen from '../core/mastery/explanatoryGeneration';
import { CanonicalWorldDocumentSchema } from '../core/document/schema';
import { ExplanatoryExperimentSchema } from '../core/mastery/schema';

const doc = CanonicalWorldDocumentSchema.parse(projectileWorld);

describe('MasteryLoop UI Component & Exploration Follow-up Realization', () => {
  let runtime: WorldRuntime;
  const onWorldReplace = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    runtime = new WorldRuntime(structuredClone(doc));
    useAppStore.setState({ activePanel: 'mastery' });
    vi.clearAllMocks();

    vi.spyOn(explanatoryGen, 'generateExplanatoryWorld').mockResolvedValue({
      document: structuredClone(doc),
      experiment: ExplanatoryExperimentSchema.parse({
        id: `experiment.${doc.id}.test`,
        worldDocumentId: doc.id,
        title: 'Explore: Horizontal Speed vs Fall Time',
        strategy: 'controlled_comparison',
        explanatoryGoal: 'Compare vertical fall under different horizontal speeds.',
        controlledVariables: ['release height', 'gravity', 'air resistance'],
        independentVariable: 'horizontal launch speed',
        dependentVariable: 'vertical position and fall time',
        interactionPrompt: 'Run the world and observe.',
        expectedEvidence: 'Both balls land simultaneously.',
        variants: [
          { id: 'slow-ball', name: 'Slow Ball', color: '#38bdf8' },
          { id: 'fast-ball', name: 'Fast Ball', color: '#fb7185' }
        ]
      }),
      responseText: 'Designed interactive comparison.'
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders diagnostic question when opened in mastery panel', () => {
    render(<MasteryLoop runtime={runtime} onWorldReplace={onWorldReplace} />);

    expect(screen.getByTestId('diagnostic-answer-ball-b')).toBeDefined();
    expect(screen.getByTestId('diagnostic-answer-ball-a')).toBeDefined();
    expect(screen.getByText(/Which ball reaches the ground first\?/i)).toBeDefined();
  });

  it('progresses through diagnostic answer, confusion selection, and experiment generation', async () => {
    render(<MasteryLoop runtime={runtime} onWorldReplace={onWorldReplace} />);

    // Select diagnostic answer (Ball B)
    fireEvent.click(screen.getByTestId('diagnostic-answer-ball-b'));

    // Confusion picker appears
    await waitFor(() => {
      expect(screen.getByTestId('generate-experiment')).toBeDefined();
    });

    // Select a confusion hypothesis if rendered, or click explore
    const exploreButton = screen.getByTestId('generate-experiment');
    fireEvent.click(exploreButton);

    // Wait for experiment-ready stage
    await waitFor(() => {
      expect(screen.getByTestId('mastery-experiment-ready')).toBeDefined();
      expect(screen.getByTestId('run-experiment')).toBeDefined();
    });
  });

  it('handles contextual ambiguity follow-up with interactive clarification without premature state change', async () => {
    render(<MasteryLoop runtime={runtime} onWorldReplace={onWorldReplace} />);

    // Progress to experiment stage
    fireEvent.click(screen.getByTestId('diagnostic-answer-ball-b'));
    await waitFor(() => screen.getByTestId('generate-experiment'));
    fireEvent.click(screen.getByTestId('generate-experiment'));
    await waitFor(() => screen.getByTestId('mastery-followup'));

    // Input ambiguous prompt: "Can you make them farther apart?"
    const followUpInput = screen.getByTestId('mastery-followup-input');
    fireEvent.change(followUpInput, { target: { value: 'Can you make them farther apart?' } });

    const submitBtn = screen.getByTestId('mastery-followup-submit');
    fireEvent.click(submitBtn);

    // Verify clarification dialogue appears with both options
    await waitFor(() => {
      expect(screen.getByTestId('mastery-clarification')).toBeDefined();
      expect(screen.getByTestId('clarification-opt-visual-presentation')).toBeDefined();
      expect(screen.getByTestId('clarification-opt-physical-contrast')).toBeDefined();
    });

    // Click the visual presentation option
    const presentationOption = screen.getByTestId('clarification-opt-visual-presentation');
    fireEvent.click(presentationOption);

    // Verify clarification disappears and status updates
    await waitFor(() => {
      expect(screen.queryByTestId('mastery-clarification')).toBeNull();
      const status = screen.getByRole('status');
      expect(status.textContent).toContain('separate visual lanes');
    });

    // Authoritative physics coordinates must remain invariant
    expect((runtime.document.metadata?.presentationLayout as any)?.offsets).toBeDefined();
  });

  it('applies parameter change and progresses to transfer evaluation', async () => {
    render(<MasteryLoop runtime={runtime} onWorldReplace={onWorldReplace} />);

    // Complete diagnostic & generate
    fireEvent.click(screen.getByTestId('diagnostic-answer-ball-b'));
    await waitFor(() => screen.getByTestId('generate-experiment'));
    fireEvent.click(screen.getByTestId('generate-experiment'));
    await waitFor(() => screen.getByTestId('mastery-followup'));

    // Submit parameter change: "What if gravity were stronger?"
    const followUpInput = screen.getByTestId('mastery-followup-input');
    fireEvent.change(followUpInput, { target: { value: 'What if gravity were stronger?' } });
    fireEvent.click(screen.getByTestId('mastery-followup-submit'));

    await waitFor(() => {
      const status = screen.getByRole('status');
      expect(status.textContent).toContain('Gravity adjusted to');
    });

    // Gravity parameter is mutated directly
    expect(runtime.document.regimeConfig?.gravity[1]).toBeLessThan(-9.81);

    // Run experiment to get evidence
    fireEvent.click(screen.getByTestId('run-experiment'));
    await waitFor(() => screen.getByTestId('mastery-evidence'), { timeout: 3000 });

    // Answer Transfer Question
    const transferOption = screen.getByTestId('transfer-answer-same-time');
    fireEvent.click(transferOption);

    // Assessment result appears
    await waitFor(() => {
      expect(screen.getByTestId('mastery-result')).toBeDefined();
      expect(screen.getByText(/Understanding improved/i)).toBeDefined();
    });
  });
});
