import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FlaskConical, Play, RotateCcw, Sparkles, X } from 'lucide-react';
import { logger } from '../core/logging/Logger';
import {
  createMasterySession,
  diagnosticQuestion,
  explanatoryExperimentFor,
  markExperimentGenerated,
  markExperimentObserved,
  markExperimentRun,
  submitDiagnosticAnswer,
  submitTransferAnswer,
  transferQuestion
} from '../core/mastery/firstLoop';
import { persistMasterySession } from '../core/mastery/persistence';
import { MasteryQuestion, MasterySession } from '../core/mastery/schema';
import { replaceWorld, WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import projectileComparisonWorld from '../worlds/projectile-speed-comparison/projectile-speed-comparison.world.json';
import './MasteryLoop.css';

const EXPERIMENT_SAMPLE_DELAY_MS = 850;

type MasteryLoopProps = {
  runtime: WorldRuntime;
  onWorldReplace: (newRuntime: WorldRuntime) => void;
};

function QuestionChoices({
  question,
  onAnswer
}: {
  question: MasteryQuestion;
  onAnswer: (optionId: string) => void;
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
    </div>
  );
}

function QuestionCard({
  eyebrow,
  question,
  onAnswer
}: {
  eyebrow: string;
  question: MasteryQuestion;
  onAnswer: (optionId: string) => void;
}) {
  return (
    <section className="mastery-question">
      <div className="mastery-eyebrow">{eyebrow}</div>
      <p className="mastery-stem">{question.stem}</p>
      <h3>{question.prompt}</h3>
      <QuestionChoices question={question} onAnswer={onAnswer} />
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

function roundEvidence(value: number): number {
  return Number(Math.max(0, value).toFixed(3));
}

export function MasteryLoop({ runtime, onWorldReplace }: MasteryLoopProps) {
  const activePanel = useAppStore(state => state.activePanel);
  const setActivePanel = useAppStore(state => state.setActivePanel);
  const [session, setSession] = useState<MasterySession>(() => createMasterySession());
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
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
    const experiment = explanatoryExperimentFor(session.diagnosis);
    const candidate = structuredClone(projectileComparisonWorld) as typeof projectileComparisonWorld & {
      metadata: { [key: string]: unknown };
    };
    candidate.metadata = {
      ...candidate.metadata,
      masteryProvenance: {
        attemptId: session.attemptId,
        conceptId: session.diagnosis.conceptId,
        diagnosisKind: session.diagnosis.kind,
        diagnosisId: session.diagnosis.kind === 'misconception' ? session.diagnosis.misconceptionId : session.diagnosis.conceptId,
        generatedExperimentId: experiment.id
      }
    };

    const result = await replaceWorld(candidate);
    if (!result.success || !result.runtime) {
      setGenerationError(result.errors?.join(' · ') || 'The experiment could not be loaded. Your current world is still intact.');
      setIsGenerating(false);
      return;
    }

    onWorldReplace(result.runtime);
    result.runtime.stop();
    useAppStore.getState().setIsPlaying(false);
    setSession(current => markExperimentGenerated(current, experiment));
    logger.info('session', 'mastery.experiment.generated', {
      attemptId: session.attemptId,
      experimentId: experiment.id,
      worldDocumentId: experiment.worldDocumentId,
      strategy: experiment.strategy
    });
    setIsGenerating(false);
  };

  const runExperiment = () => {
    if (session.stage !== 'experiment-ready' || runtime.document.id !== session.experiment?.worldDocumentId) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);

    runtime.resetVisualizationHistory();
    runtime.start();
    useAppStore.getState().setIsPlaying(true);
    setSession(current => markExperimentRun(current));

    timerRef.current = window.setTimeout(() => {
      const slow = runtime.physics?.getTransform('slow-ball')?.position;
      const fast = runtime.physics?.getTransform('fast-ball')?.position;

      const evidence = {
        verticalSeparationMeters: roundEvidence(slow && fast ? Math.abs(slow[1] - fast[1]) : 0),
        slowHorizontalTravelMeters: roundEvidence(slow ? Math.abs(slow[0] - (-6)) : 0),
        fastHorizontalTravelMeters: roundEvidence(fast ? Math.abs(fast[0] - (-4)) : 0)
      };
      setSession(current => current.stage === 'experiment-running'
        ? markExperimentObserved(current, evidence)
        : current);
      logger.info('session', 'mastery.experiment.observed', {
        attemptId: session.attemptId,
        experimentId: session.experiment?.id,
        ...evidence
      });
      timerRef.current = null;
    }, EXPERIMENT_SAMPLE_DELAY_MS);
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
    setSession(createMasterySession());
  };

  if (activePanel !== 'mastery') return null;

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
          <QuestionCard eyebrow="Make a prediction" question={diagnosticQuestion} onAnswer={answerDiagnostic} />
        )}

        {session.stage === 'diagnosed' && session.diagnosis && (
          <section className="mastery-diagnosis" data-testid="mastery-diagnosis">
            <div className={`mastery-diagnosis__badge ${session.diagnosis.kind}`}>
              {session.diagnosis.kind === 'concept' ? 'Concept identified' : 'Misconception identified'}
            </div>
            <h3>{session.diagnosis.title}</h3>
            <p>{session.diagnosis.explanation}</p>
            <div className="mastery-objective">
              <span>Learning objective</span>
              {diagnosticQuestion.objective}
            </div>
            <button className="mastery-primary" type="button" onClick={generateExperiment} disabled={isGenerating} data-testid="generate-experiment">
              <FlaskConical size={16} /> {isGenerating ? 'Building controlled comparison…' : 'Generate explanatory experiment'}
            </button>
            {generationError && <p className="mastery-error" role="alert">{generationError}</p>}
          </section>
        )}

        {session.stage === 'experiment-ready' && session.experiment && (
          <section className="mastery-experiment" data-testid="mastery-experiment-ready">
            <div className="mastery-eyebrow">Generated from your answer</div>
            <h3>4 m/s vs 8 m/s</h3>
            <p>{session.experiment.explanatoryGoal}</p>
            <div className="mastery-legend">
              <span><i className="slow" /> Blue · 4 m/s</span>
              <span><i className="fast" /> Coral · 8 m/s</span>
            </div>
            <div className="mastery-variable-grid">
              <div><span>Change</span>{session.experiment.independentVariable}</div>
              <div><span>Measure</span>{session.experiment.dependentVariable}</div>
            </div>
            <p className="mastery-instruction">{session.experiment.interactionPrompt}</p>
            <button
              className="mastery-primary mastery-run"
              type="button"
              onClick={runExperiment}
              disabled={runtime.document.id !== session.experiment.worldDocumentId}
              data-testid="run-experiment"
            >
              <Play size={16} fill="currentColor" /> Run comparison and explore
            </button>
          </section>
        )}

        {session.stage === 'experiment-running' && (
          <section className="mastery-running" data-testid="mastery-experiment-running">
            <div className="mastery-pulse"><span /></div>
            <div>
              <div className="mastery-eyebrow">Collecting evidence</div>
              <h3>Track height, not distance</h3>
              <p>The trails are different horizontally. Keep exploring while the evidence snapshot is collected.</p>
            </div>
          </section>
        )}

        {session.stage === 'transfer' && session.evidence && (
          <>
            <section className="mastery-evidence" data-testid="mastery-evidence">
              <div className="mastery-evidence__icon"><CheckCircle2 size={18} /></div>
              <div>
                <span>Observed evidence</span>
                <strong>{session.evidence.verticalSeparationMeters.toFixed(3)} m vertical separation</strong>
                <small>
                  Coral traveled {session.evidence.fastHorizontalTravelMeters.toFixed(1)} m; blue traveled {session.evidence.slowHorizontalTravelMeters.toFixed(1)} m.
                </small>
              </div>
            </section>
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
