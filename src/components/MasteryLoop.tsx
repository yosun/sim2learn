import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FlaskConical, MessageCircleQuestion, Play, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import { logger } from '../core/logging/Logger';
import { captureExperimentEvidence, captureExperimentStart } from '../core/mastery/evidence';
import {
  deriveExperimentAfterRegeneration,
  generateExplanatoryWorld,
  requestExplorationFollowUp
} from '../core/mastery/explanatoryGeneration';
import {
  createMasterySession,
  diagnosticQuestion,
  markExperimentGenerated,
  markExperimentObserved,
  markExperimentReset,
  markExperimentRun,
  misconceptionHypotheses,
  recordExplorationFollowUp,
  requestExplanation,
  submitDiagnosticAnswer,
  submitTransferAnswer,
  transferQuestion,
  UNCERTAIN_DIAGNOSTIC_OPTION_ID
} from '../core/mastery/firstLoop';
import { persistMasterySession } from '../core/mastery/persistence';
import { MasteryQuestion, MasterySession } from '../core/mastery/schema';
import { replaceWorld, WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import './MasteryLoop.css';

const EXPERIMENT_SAMPLE_DELAY_MS = 850;

type MasteryLoopProps = {
  runtime: WorldRuntime;
  onWorldReplace: (newRuntime: WorldRuntime) => void;
};

function QuestionChoices({
  question,
  onAnswer,
  allowUncertain = false
}: {
  question: MasteryQuestion;
  onAnswer: (optionId: string) => void;
  allowUncertain?: boolean;
}) {
  return (
    <div className="mastery-choices" role="radiogroup" aria-label={question.prompt}>
      {question.options.map((option, index) => (
        <button
          key={option.id}
          type="button"
          className="mastery-choice"
          onClick={() => onAnswer(option.id)}
          data-testid={`${question.kind}-answer-${option.id}`}
        >
          <span>{String.fromCharCode(65 + index)}</span>
          {option.label}
        </button>
      ))}
      {allowUncertain && (
        <button
          type="button"
          className="mastery-choice mastery-choice--uncertain"
          onClick={() => onAnswer(UNCERTAIN_DIAGNOSTIC_OPTION_ID)}
          data-testid="diagnostic-answer-uncertain"
        >
          <span>?</span>
          I’m not sure yet.
        </button>
      )}
    </div>
  );
}

function QuestionCard({
  eyebrow,
  question,
  onAnswer,
  allowUncertain = false
}: {
  eyebrow: string;
  question: MasteryQuestion;
  onAnswer: (optionId: string) => void;
  allowUncertain?: boolean;
}) {
  return (
    <section className="mastery-question">
      <div className="mastery-eyebrow">{eyebrow}</div>
      <p className="mastery-stem">{question.stem}</p>
      <h3>{question.prompt}</h3>
      <QuestionChoices question={question} onAnswer={onAnswer} allowUncertain={allowUncertain} />
      <p className="mastery-source">{question.source}</p>
    </section>
  );
}

function ProgressRail({ session }: { session: MasterySession }) {
  const current = session.stage === 'diagnostic'
    ? 0
    : session.stage === 'diagnosed' || session.stage === 'experiment-ready' || session.stage === 'experiment-running'
      ? 1
      : session.stage === 'transfer'
        ? 2
        : 3;
  const labels = ['Question', 'Experiment', 'Transfer', 'Result'];

  return (
    <ol className="mastery-progress" aria-label="Mastery loop progress">
      {labels.map((label, index) => (
        <li key={label} className={index < current ? 'done' : index === current ? 'active' : ''}>
          <span>{index < current ? '✓' : index + 1}</span>
          <small>{label}</small>
        </li>
      ))}
    </ol>
  );
}

export function MasteryLoop({ runtime, onWorldReplace }: MasteryLoopProps) {
  const activePanel = useAppStore(state => state.activePanel);
  const setActivePanel = useAppStore(state => state.setActivePanel);
  const [session, setSession] = useState<MasterySession>(() => createMasterySession());
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedHypothesisId, setSelectedHypothesisId] = useState<string | undefined>();
  const [confusionText, setConfusionText] = useState('');
  const [followUpText, setFollowUpText] = useState('');
  const [followUpStatus, setFollowUpStatus] = useState<string | null>(null);
  const [isApplyingFollowUp, setIsApplyingFollowUp] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      persistMasterySession(session);
    } catch (error) {
      logger.warn('session', 'mastery.persistence.failed', {
        attemptId: session.attemptId,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  }, [session]);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const answerDiagnostic = (optionId: string) => {
    setSession(current => {
      const next = submitDiagnosticAnswer(current, optionId);
      logger.info('session', 'mastery.diagnostic.submitted', {
        attemptId: next.attemptId,
        optionId,
        correct: next.diagnosticResponse?.correct ?? false,
        diagnosis: next.diagnosis?.title
      });
      return next;
    });
  };

  const generateExperiment = async () => {
    if (!session.diagnosis || isGenerating) return;
    setIsGenerating(true);
    setGenerationError(null);
    try {
      const requestedSession = requestExplanation(session, {
        ...(selectedHypothesisId ? { selectedHypothesisId } : {}),
        ...(confusionText.trim() ? { confusionText: confusionText.trim() } : {})
      });
      setSession(requestedSession);
      const generated = await generateExplanatoryWorld(requestedSession.explanationContext!);
      const result = await replaceWorld(generated.document);
      if (!result.success || !result.runtime) {
        throw new Error(result.errors?.join(' · ') || 'The experiment could not be loaded. Your current world is still intact.');
      }

      onWorldReplace(result.runtime);
      result.runtime.stop();
      useAppStore.getState().setIsPlaying(false);
      setSession(current => markExperimentGenerated(current, generated.experiment));
      logger.info('session', 'mastery.experiment.generated', {
        attemptId: session.attemptId,
        experimentId: generated.experiment.id,
        worldDocumentId: generated.experiment.worldDocumentId,
        strategy: generated.experiment.strategy
      });
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsGenerating(false);
    }
  };

  const runExperiment = () => {
    if (session.stage !== 'experiment-ready' || runtime.document.id !== session.experiment?.worldDocumentId) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);

    runtime.resetVisualizationHistory();
    const initialPositions = captureExperimentStart(runtime);
    runtime.start();
    useAppStore.getState().setIsPlaying(true);
    setSession(current => markExperimentRun(current));

    timerRef.current = window.setTimeout(() => {
      try {
        const evidence = captureExperimentEvidence(runtime, initialPositions);
        setSession(current => current.stage === 'experiment-running'
          ? markExperimentObserved(current, evidence)
          : current);
        logger.info('session', 'mastery.experiment.observed', {
          attemptId: session.attemptId,
          experimentId: session.experiment?.id,
          observations: evidence.observations.length,
          comparisons: evidence.comparisons.length
        });
      } catch (error) {
        setGenerationError(error instanceof Error ? error.message : String(error));
        setSession(current => current.stage === 'experiment-running'
          ? markExperimentReset(current)
          : current);
      }
      timerRef.current = null;
    }, EXPERIMENT_SAMPLE_DELAY_MS);
  };

  const applyExplorationFollowUp = async () => {
    const learnerPrompt = followUpText.trim();
    if (!learnerPrompt || !session.explanationContext || !session.experiment || isApplyingFollowUp) return;
    if (!['experiment-ready', 'transfer'].includes(session.stage)) return;

    setIsApplyingFollowUp(true);
    setGenerationError(null);
    setFollowUpStatus(null);
    try {
      const followUpResult = await requestExplorationFollowUp(
        session.explanationContext,
        session.experiment,
        runtime.document,
        learnerPrompt
      );
      const { prompt } = followUpResult;
      let { response } = followUpResult;

      if (response.command) {
        const preview = runtime.previewCommand(response.command);
        if (!preview.valid) throw new Error(`That change conflicts with the current world: ${preview.conflicts.join(' · ')}`);
        runtime.dispatchCommand(response.command);
        setSession(current => recordExplorationFollowUp(current, {
          prompt: learnerPrompt,
          outcome: 'command',
          commandType: response.command!.type,
          responseText: response.text
        }));
        setFollowUpStatus(response.text && response.text.length <= 180
          ? response.text
          : 'The experiment was updated through a Worldmatica command.');
      } else {
        let generatedForFollowUp: Awaited<ReturnType<typeof generateExplanatoryWorld>> | undefined;
        if (!response.newWorldDocument) {
          const previousFollowUps = session.events.flatMap(item => (
            item.type === 'mastery.exploration.followup.applied' ? [`Follow-up: ${item.data.prompt}`] : []
          ));
          const regeneratedContext = {
            ...session.explanationContext,
            learnerRequest: {
              ...session.explanationContext.learnerRequest,
              confusionText: [
                session.explanationContext.learnerRequest.confusionText,
                ...previousFollowUps,
                `Follow-up: ${learnerPrompt}`
              ]
                .filter(Boolean)
                .join('\n')
            }
          };
          generatedForFollowUp = await generateExplanatoryWorld(regeneratedContext);
          response = {
            text: generatedForFollowUp.responseText,
            newWorldDocument: generatedForFollowUp.document
          };
        }

        const regenerated = generatedForFollowUp ?? deriveExperimentAfterRegeneration(
          session.explanationContext,
          response.newWorldDocument!,
          response,
          prompt
        );
        const result = await replaceWorld(regenerated.document);
        if (!result.success || !result.runtime) {
          throw new Error(result.errors?.join(' · ') || 'The revised experiment could not be loaded. The current world is still intact.');
        }
        onWorldReplace(result.runtime);
        if (session.stage === 'experiment-ready') {
          result.runtime.stop();
          useAppStore.getState().setIsPlaying(false);
        }
        setSession(current => recordExplorationFollowUp(current, {
          prompt: learnerPrompt,
          outcome: 'regenerated-world',
          worldDocumentId: regenerated.document.id,
          responseText: response.text
        }, regenerated.experiment));
        setFollowUpStatus(`The experiment was regenerated around “${learnerPrompt}”.`);
      }
      setFollowUpText('');
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsApplyingFollowUp(false);
    }
  };

  const answerTransfer = (optionId: string) => {
    setSession(current => {
      const next = submitTransferAnswer(current, optionId);
      logger.info('session', 'mastery.assessment.completed', {
        attemptId: next.attemptId,
        optionId,
        status: next.assessment?.status,
        delta: next.assessment?.delta
      });
      return next;
    });
  };

  const restart = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    runtime.stop();
    useAppStore.getState().setIsPlaying(false);
    setGenerationError(null);
    setFollowUpStatus(null);
    setSelectedHypothesisId(undefined);
    setConfusionText('');
    setFollowUpText('');
    setSession(createMasterySession());
  };

  if (activePanel !== 'mastery') return null;

  const explorationFollowUp = session.experiment && session.explanationContext && (
    <section className="mastery-followup" data-testid="mastery-followup">
      <div className="mastery-eyebrow"><MessageCircleQuestion size={13} /> Direct the experiment</div>
      <h4>What do you want to try next?</h4>
      <p>Ask for a new condition, comparison, explanation, or stronger visual contrast.</p>
      <form onSubmit={event => { event.preventDefault(); void applyExplorationFollowUp(); }}>
        <textarea
          value={followUpText}
          onChange={event => setFollowUpText(event.target.value)}
          placeholder="For example: What if gravity were stronger?"
          maxLength={1000}
          rows={2}
          aria-label="Experiment follow-up question or change"
          data-testid="mastery-followup-input"
        />
        <button
          className="mastery-secondary mastery-followup__send"
          type="submit"
          disabled={!followUpText.trim() || isApplyingFollowUp}
          data-testid="mastery-followup-submit"
        >
          <Send size={13} /> {isApplyingFollowUp ? 'Updating experiment…' : 'Apply through Worldmatica'}
        </button>
      </form>
      {followUpStatus && <p className="mastery-followup__status" role="status">{followUpStatus}</p>}
      {generationError && <p className="mastery-error" role="alert">{generationError}</p>}
    </section>
  );

  return (
    <aside className="panel right-panel mastery-loop" data-testid="mastery-loop" aria-label="GRE Physics mastery loop">
      <header className="mastery-header">
        <div>
          <span><Sparkles size={13} /> MASTERY LOOP 01</span>
          <h2>Can an experiment change your mind?</h2>
        </div>
        <div className="mastery-gre-badge">GRE · PHYSICS</div>
        <button
          className="mastery-close"
          type="button"
          onClick={() => setActivePanel('none')}
          aria-label="Close learning panel and keep exploring"
          title="Close panel — the simulation keeps running"
        >
          <X size={16} />
        </button>
      </header>

      <p className="mastery-explore-note">
        The world stays live. Close this panel anytime to explore freely with the normal sandbox tools.
      </p>

      <ProgressRail session={session} />

      <div className="mastery-body">
        {session.stage === 'diagnostic' && (
          <QuestionCard eyebrow="Make a prediction" question={diagnosticQuestion} onAnswer={answerDiagnostic} allowUncertain />
        )}

        {session.stage === 'diagnosed' && session.diagnosis && (
          <section className="mastery-diagnosis" data-testid="mastery-diagnosis">
            <div className={`mastery-diagnosis__badge ${session.diagnosis.kind}`}>
              {session.diagnosis.kind === 'concept' ? 'Current reasoning' : session.diagnosis.kind === 'uncertain' ? 'Uncertainty noted' : 'Working hypothesis'}
            </div>
            <h3>{session.diagnosis.title}</h3>
            <p>{session.diagnosis.explanation}</p>
            <div className="mastery-objective">
              <span>Learning objective</span>
              {diagnosticQuestion.objective}
            </div>
            <fieldset className="mastery-confusion-picker">
              <legend>What might be tripping you up?</legend>
              <p>Select a possibility if one feels close. This guides the experiment; it does not lock you into a diagnosis.</p>
              <div>
                {misconceptionHypotheses.map(hypothesis => (
                  <button
                    key={hypothesis.id}
                    type="button"
                    className={selectedHypothesisId === hypothesis.id ? 'selected' : ''}
                    aria-pressed={selectedHypothesisId === hypothesis.id}
                    onClick={() => setSelectedHypothesisId(current => current === hypothesis.id ? undefined : hypothesis.id)}
                    data-testid={`confusion-${hypothesis.id}`}
                  >
                    {hypothesis.title}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="mastery-confusion-text">
              <span>What are you confused about?</span>
              <textarea
                value={confusionText}
                onChange={event => setConfusionText(event.target.value)}
                placeholder="Say what you expected, what feels contradictory, or what you want the experiment to make visible."
                maxLength={1000}
                rows={3}
                data-testid="mastery-confusion-input"
              />
            </label>
            <button className="mastery-primary" type="button" onClick={generateExperiment} disabled={isGenerating} data-testid="generate-experiment">
              <FlaskConical size={16} /> {isGenerating ? 'Designing around your question…' : 'Show me'}
            </button>
            {generationError && <p className="mastery-error" role="alert">{generationError}</p>}
          </section>
        )}

        {session.stage === 'experiment-ready' && session.experiment && (
          <>
            <section className="mastery-experiment" data-testid="mastery-experiment-ready">
              <div className="mastery-eyebrow">Generated from your direction · {session.experiment.strategy.replaceAll('_', ' ')}</div>
              <h3>{session.experiment.title ?? runtime.document.name}</h3>
              <p>{session.experiment.explanatoryGoal}</p>
              {session.experiment.variants && session.experiment.variants.length > 0 && (
                <div className="mastery-legend">
                  {session.experiment.variants.map(variant => (
                    <span key={variant.id}>
                      <i style={{ color: variant.color, background: variant.color }} /> {variant.name}
                    </span>
                  ))}
                </div>
              )}
              <div className="mastery-variable-grid">
                <div><span>Change</span>{session.experiment.independentVariable}</div>
                <div><span>Observe</span>{session.experiment.dependentVariable}</div>
              </div>
              <details className="mastery-controls">
                <summary>What stays controlled</summary>
                <p>{session.experiment.controlledVariables.join(' · ')}</p>
              </details>
              <p className="mastery-instruction">{session.experiment.interactionPrompt}</p>
              <button
                className="mastery-primary mastery-run"
                type="button"
                onClick={runExperiment}
                disabled={runtime.document.id !== session.experiment.worldDocumentId}
                data-testid="run-experiment"
              >
                <Play size={16} fill="currentColor" /> Run and collect evidence
              </button>
            </section>
            {explorationFollowUp}
          </>
        )}

        {session.stage === 'experiment-running' && (
          <section className="mastery-running" data-testid="mastery-experiment-running">
            <div className="mastery-pulse"><span /></div>
            <div>
              <div className="mastery-eyebrow">Collecting evidence</div>
              <h3>Watch what changes—and what does not</h3>
              <p>The world remains interactive while Worldmatica captures a short motion snapshot.</p>
            </div>
          </section>
        )}

        {session.stage === 'transfer' && session.evidence && (
          <>
            <section className="mastery-evidence" data-testid="mastery-evidence">
              <div className="mastery-evidence__icon"><CheckCircle2 size={18} /></div>
              <div>
                <span>Observed evidence</span>
                {'observations' in session.evidence ? (
                  <>
                    <strong>{session.evidence.summary}</strong>
                    <small>
                      {session.evidence.observations.slice(0, 3).map(observation => (
                        <span key={observation.entityId}>{observation.label}: {observation.displacementMeters.toFixed(3)} m displacement</span>
                      ))}
                      {session.evidence.comparisons[0] && (
                        <span>{session.evidence.comparisons[0].verticalSeparationMeters.toFixed(3)} m vertical separation between the first two observed entities</span>
                      )}
                    </small>
                  </>
                ) : (
                  <>
                    <strong>{session.evidence.verticalSeparationMeters.toFixed(3)} m vertical separation</strong>
                    <small>Fast object traveled {session.evidence.fastHorizontalTravelMeters.toFixed(1)} m; slow object traveled {session.evidence.slowHorizontalTravelMeters.toFixed(1)} m.</small>
                  </>
                )}
              </div>
            </section>
            {explorationFollowUp}
            <div className="mastery-assessment-divider">
              <span>Controlled mastery check</span>
              Your experiment can keep changing. This independent question stays fixed so the comparison remains meaningful.
            </div>
            <QuestionCard eyebrow="Transfer — new situation" question={transferQuestion} onAnswer={answerTransfer} />
          </>
        )}

        {session.stage === 'complete' && session.assessment && (
          <section className={`mastery-result mastery-result--${session.assessment.status}`} data-testid="mastery-result">
            <div className="mastery-result__status">
              {session.assessment.status === 'improved' ? 'Understanding improved' : session.assessment.status === 'retained' ? 'Understanding retained' : 'More evidence needed'}
            </div>
            <div className="mastery-score" aria-label={`Score changed from ${session.assessment.preScore} to ${session.assessment.postScore}`}>
              <div><span>Before</span><strong>{session.assessment.preScore}/1</strong></div>
              <b>→</b>
              <div><span>Transfer</span><strong>{session.assessment.postScore}/1</strong></div>
              <em>{session.assessment.delta > 0 ? `+${session.assessment.delta}` : session.assessment.delta}</em>
            </div>
            <p>{session.assessment.summary}</p>
            <div className="mastery-rubric">
              <span>Evidence rule</span>
              Improvement requires correcting the diagnosed idea on a novel, isomorphic question.
            </div>
            <details className="mastery-trace">
              <summary>Evidence & provenance · {session.events.length} events</summary>
              <ol>
                {session.events.map(item => (
                  <li key={item.id}>
                    <span>{item.type.replace('mastery.', '').replaceAll('.', ' · ')}</span>
                    <time>{new Date(item.occurredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                  </li>
                ))}
              </ol>
              <code>{session.attemptId}</code>
            </details>
            <button className="mastery-secondary" type="button" onClick={restart}>
              <RotateCcw size={14} /> Try the loop again
            </button>
          </section>
        )}
      </div>
    </aside>
  );
}
