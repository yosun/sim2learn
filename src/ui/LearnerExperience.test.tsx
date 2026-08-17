// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import angryBirdsWorld from '../worlds/angry-birds/angry-birds.world.json';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { WorldIntelligence } from '../core/ai/WorldIntelligence';
import { useAppStore } from './store';
import { LearnerExperience } from './LearnerExperience';

describe('LearnerExperience', () => {
  let runtime: WorldRuntime;

  beforeEach(() => {
    runtime = new WorldRuntime(structuredClone(angryBirdsWorld as never));
    useAppStore.setState({
      experienceMode: 'learn',
      isPlaying: false,
      interactionMode: 'interact',
      chatMessages: [],
      learnerEpisode: { actions: [], observations: [], conceptualErrors: [], masterySignals: [] }
    });
  });

  afterEach(() => {
    runtime.stop();
    runtime.physics?.dispose();
    cleanup();
    vi.restoreAllMocks();
  });

  it('progressively reveals manipulation and evidence after a prediction', () => {
    render(<LearnerExperience runtime={runtime} />);

    expect(screen.getByLabelText('Learner prediction')).toBeDefined();
    expect(screen.queryByTitle('Play Physics')).toBeNull();
    expect(screen.queryByLabelText('Experiment manipulables')).toBeNull();

    fireEvent.change(screen.getByLabelText('Learner prediction'), {
      target: { value: 'A larger pull will make the bird travel faster.' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Lock prediction/ }));

    expect(screen.getByTitle('Play Physics')).toBeDefined();
    expect(screen.getByLabelText('Experiment manipulables')).toBeDefined();
    expect(screen.queryByLabelText('Learner evidence explanation')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /I changed it/ }));
    expect(screen.getByLabelText('Learner evidence explanation')).toBeDefined();
  });

  it('places Gemini guidance in a dismissible experiment context instead of chat history', async () => {
    vi.spyOn(WorldIntelligence, 'respondToWorldRequest').mockResolvedValueOnce({
      kind: 'explanation',
      text: 'Compare the launch direction with the first part of the bird’s path.',
      reasoning: 'This points attention to the causal relationship.'
    });
    render(<LearnerExperience runtime={runtime} />);
    fireEvent.change(screen.getByLabelText('Learner prediction'), {
      target: { value: 'The launch vector sets the path.' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Lock prediction/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Help me notice' }));

    await waitFor(() => {
      expect(screen.getByText(/Compare the launch direction/)).toBeDefined();
    });
    expect(useAppStore.getState().chatMessages).toHaveLength(0);
    fireEvent.click(screen.getByLabelText('Dismiss contextual guidance'));
    expect(screen.queryByText(/Compare the launch direction/)).toBeNull();
  });
});
