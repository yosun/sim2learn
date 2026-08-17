import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Camera,
  Check,
  ChevronDown,
  Crosshair,
  Eye,
  FlaskConical,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X
} from 'lucide-react';
import { WorldRuntime, replaceWorld } from '../core/runtime/WorldRuntime';
import { WorldIntelligence } from '../core/ai/WorldIntelligence';
import { GenerativePipeline } from '../core/ai/GenerativePipeline';
import { logger } from '../core/logging/Logger';
import { ObservableState } from '../core/observables/schema';
import { useAppStore } from './store';
import { composeSemanticExperience, SemanticObservable, SemanticParameter } from './semanticComposition';
import './LearnerExperience.css';

type LearnerExperienceProps = Readonly<{
  runtime: WorldRuntime;
  onWorldReplace?: (newRuntime: WorldRuntime) => void;
}>;

type ExperimentPhase = 'predict' | 'experiment' | 'reflect';
type ContextAction = 'notice' | 'explain' | 'next-challenge';

const PHASES: readonly Readonly<{ id: ExperimentPhase; label: string }>[] = [
  { id: 'predict', label: 'Predict' },
  { id: 'experiment', label: 'Experiment' },
  { id: 'reflect', label: 'Explain' }
];

export function LearnerExperience({ runtime, onWorldReplace }: LearnerExperienceProps) {
  const composition = useMemo(() => composeSemanticExperience(runtime.document), [runtime]);
  const isPlaying = useAppStore(state => state.isPlaying);
  const setIsPlaying = useAppStore(state => state.setIsPlaying);
  const interactionMode = useAppStore(state => state.interactionMode);
  const setInteractionMode = useAppStore(state => state.setInteractionMode);
  const setLearnerPhase = useAppStore(state => state.setLearnerPhase);
  const requestCameraHome = useAppStore(state => state.requestCameraHome);
  const isCameraAtInteractionView = useAppStore(state => state.isCameraAtInteractionView);
  const learnerEpisode = useAppStore(state => state.learnerEpisode);
  const [phase, setPhase] = useState<ExperimentPhase>('predict');
  const [prediction, setPrediction] = useState('');
  const [evidence, setEvidence] = useState('');
  const [evidenceSaved, setEvidenceSaved] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [liveValues, setLiveValues] = useState<Map<string, ObservableState>>(new Map());
  const [parameterRevision, setParameterRevision] = useState(0);
  const [contextAction, setContextAction] = useState<ContextAction | null>(null);
  const [contextResult, setContextResult] = useState<string | null>(null);
  const [contextError, setContextError] = useState<string | null>(null);

  useEffect(() => {
    runtime.stop();
    useAppStore.getState().setIsPlaying(false);
    useAppStore.getState().setInteractionMode('interact');
    setPhase('predict');
    setLearnerPhase('predict');
    setPrediction('');
    setEvidence('');
    setEvidenceSaved(false);
    setHasInteracted(false);
    setContextAction(null);
    setContextResult(null);
    setContextError(null);
  }, [runtime, setLearnerPhase]);

  useEffect(() => {
    const update = () => setLiveValues(new Map(runtime.observables.getAllStates()));
    update();
    const interval = window.setInterval(update, 160);
    return () => window.clearInterval(interval);
  }, [runtime]);

  const lockPrediction = () => {
    const text = prediction.trim();
    if (!text) return;
    useAppStore.getState().recordLearnerAction({ type: 'prediction', text, timestampMs: Date.now() });
    setPhase('experiment');
    setLearnerPhase('experiment');
  };

  const togglePlay = () => {
    if (isPlaying) {
      runtime.stop();
    } else {
      runtime.start();
      useAppStore.getState().recordLearnerAction({ type: 'play', timestampMs: Date.now() });
      setHasInteracted(true);
    }
    setIsPlaying(!isPlaying);
  };

  const resetExperiment = async () => {
    useAppStore.getState().recordLearnerAction({ type: 'reset', timestampMs: Date.now() });
    if (!onWorldReplace) {
      runtime.stop();
      runtime.physics?.reset();
      runtime.physics?.reconcile(runtime.document);
      runtime.resetVisualizationHistory();
      setIsPlaying(false);
      setHasInteracted(false);
      requestCameraHome();
      return;
    }
    const result = await replaceWorld(runtime.getInitialDocument());
    if (!result.success || !result.runtime) {
      setContextError(result.errors?.join(' · ') || 'The experiment could not be reset. The current valid world is still active.');
      return;
    }
    onWorldReplace(result.runtime);
    result.runtime.stop();
    useAppStore.getState().setIsPlaying(false);
    useAppStore.getState().setInteractionMode('interact');
    useAppStore.getState().requestCameraHome();
  };

  const markObserved = () => {
    useAppStore.getState().recordLearnerAction({
      type: 'world-command',
      commandType: 'learner.observed-manipulation',
      timestampMs: Date.now()
    });
    setHasInteracted(true);
    setPhase('reflect');
    setLearnerPhase('reflect');
  };

  const saveEvidence = () => {
    const text = evidence.trim();
    if (!text || evidenceSaved) return;
    const store = useAppStore.getState();
    store.recordLearnerObservation({ text, timestampMs: Date.now() });
    store.recordLearnerAction({ type: 'explanation', text, timestampMs: Date.now() });
    setEvidenceSaved(true);
  };

  const applyParameter = (item: SemanticParameter, value: number) => {
    const entity = runtime.document.entities[item.entityId];
    if (!entity) return;
    const nextCapabilities = structuredClone(entity.capabilities);
    const model = nextCapabilities.find(capability =>
      capability.type === 'simulation.causalModel' && capability.id === item.modelId
    );
    if (model?.type !== 'simulation.causalModel') return;
    const parameter = model.parameters.find(candidate => candidate.id === item.parameter.id);
    if (!parameter) return;
    parameter.value = value;
    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: item.entityId,
      patch: { capabilities: nextCapabilities }
    });
    useAppStore.getState().recordLearnerAction({
      type: 'parameter-change',
      parameterId: item.parameter.id,
      value,
      timestampMs: Date.now()
    });
    setHasInteracted(true);
    setParameterRevision(revision => revision + 1);
  };

  const requestContextHelp = async (action: Exclude<ContextAction, 'next-challenge'>) => {
    setContextAction(action);
    setContextResult(null);
    setContextError(null);
    const prompt = action === 'notice'
      ? `Inside this experiment, give one concise observation cue that helps the learner notice how ${composition.primaryPath.cause} affects ${composition.primaryPath.effect}. Do not modify the world and do not ask an unrelated question.`
      : `Explain, in at most three short sentences, why ${composition.primaryPath.cause} ${composition.primaryPath.relationship} ${composition.primaryPath.effect}. Tie the explanation to what is visible in this exact experiment. Do not modify the world.`;
    try {
      const response = await WorldIntelligence.respondToWorldRequest({
        history: [{ role: 'user', content: prompt }],
        document: runtime.document,
        recentInteractionHistory: learnerEpisode.actions.slice(-8).map(actionItem => actionItem.type)
      }, {
        traceId: useAppStore.getState().intelligenceTrace?.traceId,
        onTrace: useAppStore.getState().appendIntelligenceStage
      });
      setContextResult(response.text);
    } catch (error) {
      setContextError(error instanceof Error ? error.message : String(error));
    } finally {
      setContextAction(null);
    }
  };

  const buildNextChallenge = async () => {
    setContextAction('next-challenge');
    setContextResult(null);
    setContextError(null);
    if (!evidenceSaved) saveEvidence();
    const intent = composition.intent;
    if (!intent || !onWorldReplace) {
      setContextError('This experiment does not include a validated semantic intent for adaptation.');
      setContextAction(null);
      return;
    }
    const episode = useAppStore.getState().learnerEpisode;
    const hasPrediction = episode.actions.some(action => action.type === 'prediction');
    const hasManipulation = episode.actions.some(action =>
      action.type === 'parameter-change' || action.type === 'play' || action.type === 'world-command'
    );
    const hasExplanation = episode.actions.some(action => action.type === 'explanation') || Boolean(evidence.trim());
    if (!hasPrediction || !hasManipulation || !hasExplanation) {
      setContextError('Make a prediction, manipulate the experiment, and save an evidence-based explanation first.');
      setContextAction(null);
      return;
    }
    try {
      const telemetrySummary = Object.values(runtime.document.entities).flatMap(entity =>
        entity.capabilities.flatMap(capability => capability.type === 'simulation.causalModel'
          ? [JSON.stringify(runtime.causalModels.getValues(entity.id, capability.id))]
          : [])
      );
      const store = useAppStore.getState();
      const learnerModel = await WorldIntelligence.updateLearnerModel({ intent, episode, telemetrySummary }, {
        traceId: store.intelligenceTrace?.traceId,
        onTrace: store.appendIntelligenceStage
      });
      const next = await WorldIntelligence.chooseNextExperiment({ intent, learnerModel }, {
        traceId: store.intelligenceTrace?.traceId,
        onTrace: store.appendIntelligenceStage
      });
      logger.info('ai', 'experimentDirector.decision', {
        action: next.action,
        challenge: next.challenge,
        intendedEvidence: next.intendedEvidence,
        hasRevisedIntent: Boolean(next.revisedIntent)
      });
      if (next.action === 'none' || !next.revisedIntent) {
        setContextResult(next.challenge);
        return;
      }
      setContextResult(`Building: ${next.challenge}`);
      const generated = await GenerativePipeline.generateFromIntent(runtime.document.name, next.revisedIntent);
      if (!generated.success || !generated.document) {
        throw new Error(generated.errors?.join(' · ') || 'The next experiment could not be compiled.');
      }
      const loaded = await replaceWorld(generated.document);
      if (!loaded.success || !loaded.runtime) {
        throw new Error(loaded.errors?.join(' · ') || 'The next experiment could not be loaded.');
      }
      onWorldReplace(loaded.runtime);
      if (generated.intelligenceTrace) useAppStore.getState().setIntelligenceTrace(generated.intelligenceTrace);
      logger.info('ai', 'learner.contextualIntervention.applied', {
        action: next.action,
        challenge: next.challenge,
        sourceWorldId: runtime.document.id,
        nextWorldId: loaded.runtime.document.id
      });
    } catch (error) {
      setContextError(error instanceof Error ? error.message : String(error));
    } finally {
      setContextAction(null);
    }
  };

  const primaryObservables = composition.observables.filter(observable => observable.importance === 'primary');
  const secondaryObservables = composition.observables.filter(observable => observable.importance === 'secondary');

  return (
    <main className={`learner-experience learner-experience--${phase}`} data-testid="learner-experience" data-experiment-phase={phase}>
      {phase === 'predict' && <div className="learner-world-gate" aria-hidden="true" />}
      <header className="learner-header">
        <div className="learner-header__identity">
          <span><FlaskConical size={13} /> {composition.representationLabel}</span>
          <h1>{runtime.document.name}</h1>
        </div>
        <details className="learner-purpose">
          <summary>What am I investigating? <ChevronDown size={13} /></summary>
          <strong>{composition.learningGoal}</strong>
          <p>{composition.thesis}</p>
        </details>
      </header>

      <nav className="learner-progress" aria-label="Experiment progress">
        {PHASES.map((item, index) => {
          const currentIndex = PHASES.findIndex(candidate => candidate.id === phase);
          return (
            <div key={item.id} className={index < currentIndex ? 'complete' : index === currentIndex ? 'active' : ''}>
              <span>{index < currentIndex ? <Check size={11} /> : index + 1}</span>
              {item.label}
            </div>
          );
        })}
      </nav>

      <section className="semantic-path" aria-label="Semantic relationship in this experiment">
        <SemanticPathNode eyebrow="Change" value={composition.primaryPath.cause} active={phase !== 'predict'} />
        <div className="semantic-path__connector">
          <ArrowRight size={17} />
          <small>{composition.primaryPath.relationship}</small>
        </div>
        <SemanticPathNode eyebrow="Watch" value={composition.primaryPath.effect} active={phase !== 'predict'} primary />
        <div className="semantic-path__connector semantic-path__connector--target"><ArrowRight size={17} /></div>
        <SemanticPathNode eyebrow="Understand" value={composition.primaryPath.target} active={phase === 'reflect'} />
      </section>

      {phase !== 'predict' && (
        <aside className="manipulation-dock" aria-label="Experiment manipulables">
          <div className="dock-heading"><Sparkles size={13} /><span>Change</span></div>
          <p>{composition.closure.learnerManipulation}</p>
          {composition.parameters.map(item => (
            <ParameterControl
              key={`${item.entityId}:${item.modelId}:${item.parameter.id}:${parameterRevision}`}
              runtime={runtime}
              item={item}
              onChange={value => applyParameter(item, value)}
            />
          ))}
          {composition.parameters.length === 0 && composition.directManipulationInstruction && (
            <div className="direct-manipulation-cue">Drag in the world<br /><strong>{composition.directManipulationInstruction}</strong></div>
          )}
          <small>Change one thing at a time so the evidence stays interpretable.</small>
        </aside>
      )}

      {phase !== 'predict' && !composition.hasCausalGraph && primaryObservables.length > 0 && (
        <aside className="evidence-dock" aria-label="Primary experiment observables">
          <div className="dock-heading"><Eye size={13} /><span>Watch</span></div>
          {primaryObservables.map(observable => (
            <ObservableReadout key={observable.id} observable={observable} runtime={runtime} liveValues={liveValues} primary />
          ))}
          {phase === 'reflect' && secondaryObservables.length > 0 && (
            <details>
              <summary>Supporting evidence ({secondaryObservables.length})</summary>
              {secondaryObservables.map(observable => (
                <ObservableReadout key={observable.id} observable={observable} runtime={runtime} liveValues={liveValues} />
              ))}
            </details>
          )}
        </aside>
      )}

      <section className="learner-stage-card" aria-live="polite" data-testid="prediction-experiment-loop">
        {phase === 'predict' && (
          <>
            <span className="stage-eyebrow">Before touching the world</span>
            <h2>{composition.closure.predictionPrompt}</h2>
            <div className="prediction-entry">
              <textarea
                value={prediction}
                onChange={event => setPrediction(event.target.value)}
                aria-label="Learner prediction"
                placeholder="I predict… because…"
                rows={2}
              />
              <button type="button" onClick={lockPrediction} disabled={!prediction.trim()}>
                Lock prediction <ArrowRight size={15} />
              </button>
            </div>
            <small>Your prediction is not graded. It makes the evidence useful.</small>
          </>
        )}

        {phase === 'experiment' && (
          <>
            <span className="stage-eyebrow">Run a clean test</span>
            <h2>{composition.closure.learnerManipulation}</h2>
            <p><Eye size={14} /> {composition.closure.observableEvidence}</p>
            <div className="stage-actions">
              <button type="button" className="context-action" onClick={() => void requestContextHelp('notice')} disabled={contextAction !== null}>
                <Lightbulb size={14} /> {contextAction === 'notice' ? 'Looking…' : 'Help me notice'}
              </button>
              <button type="button" className="primary-action" onClick={markObserved}>
                {hasInteracted ? 'I have evidence' : 'I changed it'} <ArrowRight size={14} />
              </button>
            </div>
          </>
        )}

        {phase === 'reflect' && (
          <>
            <span className="stage-eyebrow">Make the relationship explicit</span>
            <h2>{composition.closure.masteryEvidence}</h2>
            <textarea
              value={evidence}
              onChange={event => {
                setEvidence(event.target.value);
                setEvidenceSaved(false);
              }}
              aria-label="Learner evidence explanation"
              placeholder="I observed… This supports my explanation because…"
              rows={3}
            />
            <div className="stage-actions stage-actions--reflect">
              <button type="button" onClick={saveEvidence} disabled={!evidence.trim() || evidenceSaved}>
                <Check size={14} /> {evidenceSaved ? 'Evidence saved' : 'Save evidence'}
              </button>
              <button type="button" className="context-action" onClick={() => void requestContextHelp('explain')} disabled={contextAction !== null}>
                <Bot size={14} /> {contextAction === 'explain' ? 'Explaining…' : 'Explain this relationship'}
              </button>
              {composition.intent && (
                <button type="button" className="primary-action" onClick={() => void buildNextChallenge()} disabled={contextAction !== null || !evidence.trim()}>
                  <Sparkles size={14} /> {contextAction === 'next-challenge' ? 'Designing…' : 'Build my next challenge'}
                </button>
              )}
            </div>
          </>
        )}

        {(contextResult || contextError) && (
          <div className={`context-result ${contextError ? 'context-result--error' : ''}`} role="status">
            <Bot size={15} />
            <p>{contextError ?? contextResult}</p>
            <button type="button" onClick={() => { setContextResult(null); setContextError(null); }} aria-label="Dismiss contextual guidance"><X size={13} /></button>
          </div>
        )}
      </section>

      {phase !== 'predict' && (
        <div className="experiment-transport" aria-label="Experiment playback controls">
          <button type="button" onClick={togglePlay} title={isPlaying ? 'Pause Physics' : 'Play Physics'}>
            {isPlaying ? <Pause size={15} /> : <Play size={15} />} {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button type="button" onClick={() => void resetExperiment()} aria-label="Reset lab to initial conditions" title="Reset lab to authored initial conditions">
            <RotateCcw size={15} /> Restart
          </button>
          <span />
          <button
            type="button"
            onClick={() => setInteractionMode(interactionMode === 'orbit' ? 'interact' : 'orbit')}
            aria-pressed={interactionMode === 'orbit'}
            title="Explore the experiment from another angle"
          >
            <Camera size={15} /> {interactionMode === 'orbit' ? 'Finish viewing' : 'View'}
          </button>
          {!isCameraAtInteractionView && (
            <button type="button" onClick={requestCameraHome} title="Restore interaction view"><Crosshair size={15} /> Front</button>
          )}
        </div>
      )}
    </main>
  );
}

function SemanticPathNode({
  eyebrow,
  value,
  active,
  primary = false
}: Readonly<{ eyebrow: string; value: string; active: boolean; primary?: boolean }>) {
  return (
    <div className={`semantic-path__node ${active ? 'active' : ''} ${primary ? 'primary' : ''}`}>
      <span>{eyebrow}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ParameterControl({
  runtime,
  item,
  onChange
}: Readonly<{ runtime: WorldRuntime; item: SemanticParameter; onChange: (value: number) => void }>) {
  const values = runtime.causalModels.getValues(item.entityId, item.modelId);
  const value = values[item.parameter.id] ?? item.parameter.value;
  return (
    <label className={`parameter-control ${item.priority === 0 ? 'parameter-control--primary' : ''}`}>
      <span><b>{item.parameter.label}</b><output>{formatNumber(value)} {item.parameter.unit}</output></span>
      <input
        type="range"
        min={item.parameter.minimum}
        max={item.parameter.maximum}
        step={item.parameter.step}
        value={value}
        onChange={event => onChange(Number(event.target.value))}
        aria-label={`Change ${item.parameter.label}`}
      />
      <small>{item.action}</small>
    </label>
  );
}

function ObservableReadout({
  observable,
  runtime,
  liveValues,
  primary = false
}: Readonly<{
  observable: SemanticObservable;
  runtime: WorldRuntime;
  liveValues: ReadonlyMap<string, ObservableState>;
  primary?: boolean;
}>) {
  let value: unknown = liveValues.get(observable.id)?.value;
  if (observable.entityId && observable.modelId && observable.stateId) {
    value = runtime.causalModels.getValues(observable.entityId, observable.modelId)[observable.stateId];
  }
  const renderedValue = formatObservableValue(value, observable.unit);
  return (
    <div className={`observable-readout ${primary ? 'observable-readout--primary' : ''}`}>
      <span>{observable.concept}</span>
      {renderedValue && <strong>{renderedValue}</strong>}
      <small>{observable.encoding}</small>
    </div>
  );
}

const formatNumber = (value: number): string => Math.abs(value) >= 100
  ? value.toFixed(0)
  : Math.abs(value) >= 10 ? value.toFixed(1) : value.toFixed(2);

const formatObservableValue = (value: unknown, unit?: string): string | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return `${formatNumber(value)}${unit ? ` ${unit}` : ''}`;
  if (Array.isArray(value) && value.every(item => typeof item === 'number')) {
    return `${value.map(item => formatNumber(item)).join(', ')}${unit ? ` ${unit}` : ''}`;
  }
  if (typeof value === 'string' || typeof value === 'boolean') return `${String(value)}${unit ? ` ${unit}` : ''}`;
  return undefined;
};
