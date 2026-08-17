import { useCallback, useEffect, useState, useRef } from 'react';
import * as THREE from 'three';
import { useAppStore } from './store';
import { WorldRuntime, ModuleRegistry } from '../core/runtime/WorldRuntime';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { AdminPanel } from './AdminPanel';
import { Play, Pause, RotateCcw, BarChart2, Bot, History, Undo, Redo, Sparkles, Move, RotateCw, Maximize2, Magnet, X, Download, Upload, Code, GitBranch, MousePointer2, Camera, Wrench, Crosshair, ListTree, Focus, GraduationCap } from 'lucide-react';
import { CommittedTransaction } from '../core/commands/schema';
import { ArticulatedAssemblyMetadata, CanonicalWorldDocument, EntityDefinition, readArticulatedAssemblyMetadata } from '../core/document/schema';
import { logger } from '../core/logging/Logger';
import { replaceWorld } from '../core/runtime/WorldRuntime';
import { loadSnapshot } from '../core/db/snapshotDb';
import { loadSnapshotFromFirestore } from '../core/firebase/cloudPersistence';
import { GitHubSyncPanel } from '../components/GitHubSyncPanel';
import { SceneGraphPanel } from '../components/SceneGraphPanel';
import { isDirectPhysicsDraggable } from '../adapters/input/EntityInteractionPolicy';
import { ExperimentClosureSchema, LearningWorldIntentSchema } from '../core/ai/intelligenceSchemas';
import { WorldIntelligence } from '../core/ai/WorldIntelligence';
import { GenerativePipeline } from '../core/ai/GenerativePipeline';
import { GeminiService } from '../core/ai/GeminiService';
import './NotebookUI.css';

const showToast = (type: string, title: string, message: string) => {
  logger.info('ui', `toast.${type}`, { title, message });
};

import { AIPromptBar } from '../components/AIPromptBar';
import { MathText } from '../components/MathText';
import { LearnerExperience } from './LearnerExperience';

interface NotebookUIProps {
  runtime: WorldRuntime;
  onWorldReplace?: (newRuntime: WorldRuntime) => void;
  onViewShowcase?: () => void;
}

function HighlightedCodeView({ code, lang = 'JSON' }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);

  let formattedCode = code;
  try {
    const parsed = JSON.parse(code);
    formattedCode = JSON.stringify(parsed, null, 2);
  } catch {}

  const lines = formattedCode.split('\n');

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      navigator.clipboard.writeText(formattedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const highlightTokens = (lineStr: string) => {
    const tokenRegex = /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|[{}[\]:,])/g;

    const elements: React.ReactNode[] = [];
    let lastIdx = 0;

    lineStr.replace(tokenRegex, (match, _p1, _p2, _p3, _p4, offset) => {
      if (offset > lastIdx) {
        elements.push(<span key={lastIdx}>{lineStr.substring(lastIdx, offset)}</span>);
      }
      lastIdx = offset + match.length;

      let color = '#c9d1d9';
      if (/^"/.test(match)) {
        if (/:$/.test(match)) {
          elements.push(<span key={offset} style={{ color: '#7ee787', fontWeight: 600 }}>{match.slice(0, -1)}</span>);
          elements.push(<span key={offset + 'colon'} style={{ color: '#8b949e' }}>:</span>);
          return match;
        } else {
          color = '#a5d6ff';
        }
      } else if (/true|false/.test(match)) {
        color = '#ff7b72';
      } else if (/null/.test(match)) {
        color = '#ff7b72';
      } else if (!isNaN(Number(match))) {
        color = '#79c0ff';
      } else {
        color = '#8b949e';
      }

      elements.push(<span key={offset} style={{ color }}>{match}</span>);
      return match;
    });

    if (lastIdx < lineStr.length) {
      elements.push(<span key={lastIdx}>{lineStr.substring(lastIdx)}</span>);
    }

    return elements;
  };

  return (
    <div className="syntax-code-editor-box" style={{
      marginTop: '8px',
      marginBottom: '8px',
      background: '#0d1117',
      border: '1px solid #30363d',
      borderRadius: '8px',
      overflow: 'hidden',
      fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
      fontSize: '11px'
    }}>
      <div style={{
        padding: '6px 10px',
        background: '#161b22',
        borderBottom: '1px solid #21262d',
        color: '#8b949e',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        fontSize: '10px',
        fontWeight: 'bold'
      }}>
        <span>💻 {lang} ADVANCED CODE VIEW</span>
        <button
          type="button"
          onClick={handleCopy}
          style={{
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid #30363d',
            color: '#c9d1d9',
            borderRadius: '4px',
            padding: '2px 8px',
            fontSize: '10px',
            cursor: 'pointer'
          }}
        >
          {copied ? '✓ Copied' : 'Copy Code'}
        </button>
      </div>

      <div style={{ display: 'flex', overflowX: 'auto', maxHeight: '220px' }}>
        <div style={{
          padding: '8px 8px',
          background: '#090d13',
          borderRight: '1px solid #21262d',
          color: '#484f58',
          userSelect: 'none',
          textAlign: 'right',
          lineHeight: '1.5'
        }}>
          {lines.map((_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>

        <pre style={{
          margin: 0,
          padding: '8px 12px',
          color: '#e6edf3',
          lineHeight: '1.5',
          whiteSpace: 'pre',
          wordBreak: 'normal',
          flex: 1
        }}>
          {lines.map((line, i) => (
            <div key={i}>{highlightTokens(line)}</div>
          ))}
        </pre>
      </div>
    </div>
  );
}

function FormattedMessageContent({ content, isCreatorMode }: { content: string; isCreatorMode: boolean }) {
  if (!content) return null;

  const parts = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="formatted-message-content">
      {parts.map((part, i) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          // Normal users only see natural language; advanced users see highlighted code
          if (!isCreatorMode) return null;

          const lines = part.slice(3, -3).trim().split('\n');
          let lang = 'JSON';
          let code = part.slice(3, -3).trim();

          if (lines[0] && !lines[0].includes('{') && !lines[0].includes('[')) {
            lang = lines[0].trim().toUpperCase();
            code = lines.slice(1).join('\n').trim();
          }

          return <HighlightedCodeView key={i} code={code} lang={lang} />;
        }

        const textPart = part.trim();
        if (!textPart) return null;

        return (
          <div key={i} style={{ whiteSpace: 'pre-wrap', marginBottom: '4px' }}>
            <MathText content={textPart} />
          </div>
        );
      })}
    </div>
  );
}

export function NotebookUI(props: NotebookUIProps) {
  const experienceMode = useAppStore(state => state.experienceMode);
  const setExperienceMode = useAppStore(state => state.setExperienceMode);
  const setIsPlaying = useAppStore(state => state.setIsPlaying);
  const setInteractionMode = useAppStore(state => state.setInteractionMode);

  const changeExperienceMode = (mode: 'learn' | 'studio') => {
    if (mode === 'learn') {
      props.runtime.start();
      setIsPlaying(true);
      setInteractionMode('interact');
    }
    setExperienceMode(mode);
  };

  return (
    <>
      {experienceMode === 'learn'
        ? <LearnerExperience runtime={props.runtime} onWorldReplace={props.onWorldReplace} />
        : <StudioNotebookUI {...props} />}
      <div className="experience-mode-switch" aria-label="Worldmatica mode">
        <button
          type="button"
          className={experienceMode === 'learn' ? 'active' : ''}
          onClick={() => changeExperienceMode('learn')}
          aria-pressed={experienceMode === 'learn'}
          title="Enter the learner experience"
        >
          <GraduationCap size={14} /> Learn
        </button>
        <button
          type="button"
          className={experienceMode === 'studio' ? 'active' : ''}
          onClick={() => changeExperienceMode('studio')}
          aria-pressed={experienceMode === 'studio'}
          title="Open authoring and diagnostics"
        >
          <Wrench size={13} /> Studio
        </button>
      </div>
    </>
  );
}

function StudioNotebookUI({ runtime, onWorldReplace, onViewShowcase }: NotebookUIProps) {
  const {
    isPlaying,
    setIsPlaying,
    interactionMode,
    setInteractionMode,
    requestCameraHome,
    requestCameraFocus,
    isCameraAtInteractionView,
    sceneGraphOpen,
    setSceneGraphOpen,
    activePanel,
    setActivePanel,
    showVectors,
    toggleShowVectors,
    transformMode,
    setTransformMode,
    transformSpace,
    setTransformSpace,
    snapEnabled,
    toggleSnapEnabled,
    snapTranslate,
    setSnapTranslate,
    snapRotateDeg,
    setSnapRotateDeg,
    snapScale,
    setSnapScale,
    selectedEntityId,
    setSelectedEntityId,
    chatMessages,

    clearChatHistory,
    creatorMode,
    setCreatorMode,
    isAiGenerating
  } = useAppStore();
  const [observableStates, setObservableStates] = useState<Map<string, any>>(new Map());
  const [installedModules, setInstalledModules] = useState<any[]>(runtime.document.installedModules || []);
  const [moduleTab, setModuleTab] = useState<'installed' | 'available'>('installed');
  const [history, setHistory] = useState<CommittedTransaction[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  
  const [selectedModel, setSelectedModel] = useState<string>('gemini-3.6-flash');
  const [geminiBackendConfigured, setGeminiBackendConfigured] = useState<boolean | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [chatMessages, isAiGenerating, activePanel]);

  useEffect(() => {
    const controller = new AbortController();
    void GeminiService.isBackendConfigured(controller.signal)
      .then(setGeminiBackendConfigured)
      .catch(() => setGeminiBackendConfigured(false));
    return () => controller.abort();
  }, []);

  const commitAiCommand = (command: any) => {
    try {
      runtime.dispatchCommand(command);
      showToast('success', 'Command Applied', `Manually merged command into world.`);
    } catch (err: any) {
      showToast('error', 'Command Failed', err?.message || 'Failed to apply command');
    }
  };

  const nudgeSelectedEntity = useCallback((axis: 0 | 1, direction: -1 | 1) => {
    if (isPlaying || !selectedEntityId) return;
    const entity = runtime.document.entities[selectedEntityId];
    if (!entity) return;

    const physicsTransform = runtime.physics?.getTransform(selectedEntityId);
    const position = [...(physicsTransform?.position ?? entity.transform?.position ?? [0, 0, 0])] as [number, number, number];
    const rotation = physicsTransform?.rotation
      ?? (entity.transform?.rotation?.type === 'quaternion' ? entity.transform.rotation.value : [0, 0, 0, 1]);
    const step = snapEnabled ? snapTranslate : 0.25;
    position[axis] = Number((position[axis] + direction * step).toFixed(4));

    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: selectedEntityId,
      patch: {
        transform: {
          position,
          rotation: { type: 'quaternion', value: rotation },
          scale: entity.transform?.scale ?? [1, 1, 1]
        }
      }
    });
  }, [isPlaying, runtime, selectedEntityId, snapEnabled, snapTranslate]);

  const rotateSelectedEntity = (direction: -1 | 1) => {
    if (isPlaying || !selectedEntityId) return;
    const entity = runtime.document.entities[selectedEntityId];
    if (!entity) return;
    const physicsTransform = runtime.physics?.getTransform(selectedEntityId);
    const position = [...(physicsTransform?.position ?? entity.transform?.position ?? [0, 0, 0])] as [number, number, number];
    const sourceRotation = physicsTransform?.rotation
      ?? (entity.transform?.rotation?.type === 'quaternion' ? entity.transform.rotation.value : [0, 0, 0, 1]);
    const quaternion = new THREE.Quaternion(...sourceRotation);
    const axis = new THREE.Vector3(0, 0, 1);
    const stepRadians = THREE.MathUtils.degToRad(snapEnabled ? snapRotateDeg : 5) * direction;
    quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, stepRadians)).normalize();
    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: selectedEntityId,
      patch: {
        transform: {
          position,
          rotation: { type: 'quaternion', value: [quaternion.x, quaternion.y, quaternion.z, quaternion.w] },
          scale: entity.transform?.scale ?? [1, 1, 1]
        }
      }
    });
  };

  const scaleSelectedEntity = (direction: -1 | 1) => {
    if (isPlaying || !selectedEntityId) return;
    const entity = runtime.document.entities[selectedEntityId];
    if (!entity) return;
    const physicsTransform = runtime.physics?.getTransform(selectedEntityId);
    const position = [...(physicsTransform?.position ?? entity.transform?.position ?? [0, 0, 0])] as [number, number, number];
    const rotation = physicsTransform?.rotation
      ?? (entity.transform?.rotation?.type === 'quaternion' ? entity.transform.rotation.value : [0, 0, 0, 1]);
    const step = snapEnabled ? snapScale : 0.05;
    const current = entity.transform?.scale ?? [1, 1, 1];
    const scale = current.map(value => Number(Math.max(0.05, value + direction * step).toFixed(4))) as [number, number, number];
    runtime.dispatchCommand({
      type: 'entity.update',
      entityId: selectedEntityId,
      patch: { transform: { position, rotation: { type: 'quaternion', value: rotation }, scale } }
    });
  };


  // Dedicated, RAF-throttled observables subscription (only active when Observables panel is open)
  useEffect(() => {
    if (activePanel !== 'observables') {
      return;
    }

    let animFrameId: number | null = null;
    let pendingUpdate = false;

    // Initial state sync when panel opens
    setObservableStates(runtime.observables.getAllStates());

    const unsubscribeObservables = runtime.observables.subscribeAll(() => {
      if (!pendingUpdate) {
        pendingUpdate = true;
        animFrameId = requestAnimationFrame(() => {
          setObservableStates(runtime.observables.getAllStates());
          pendingUpdate = false;
        });
      }
    });

    return () => {
      unsubscribeObservables();
      if (animFrameId !== null) {
        cancelAnimationFrame(animFrameId);
      }
    };
  }, [runtime, activePanel]);

  useEffect(() => {
    const updateHistory = () => {
      setHistory(runtime.commands.getHistory());
      setHistoryIndex(runtime.commands.getHistoryIndex());
      setInstalledModules([...(runtime.document.installedModules || [])]);
    };
    
    // Initial history sync
    updateHistory();
    const unsubscribeHistory = runtime.commands.subscribe(updateHistory);

    // Admin Panel access control: keyboard shortcut (Cmd/Ctrl + Shift + A) & URL query param (?admin)
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        useAppStore.setState((state) => ({
          activePanel: state.activePanel === 'admin' ? 'none' : 'admin'
        }));
      }
    };

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('admin')) {
        setActivePanel('admin');
      }
      (window as any).__openAdminPanel = () => setActivePanel('admin');
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      unsubscribeHistory();
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleKeyDown);
      }
    };
  }, [runtime, setActivePanel]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = (e.target as HTMLElement)?.tagName?.toUpperCase();
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }

      if (interactionMode !== 'edit' || isPlaying) return;

      const key = e.key.toLowerCase();
      if (key === 'm') {
        setTransformMode('translate');
      } else if (key === 'e') {
        setTransformMode('rotate');
      } else if (key === 's') {
        setTransformMode('scale');
      } else if (key === 'q') {
        setTransformSpace(transformSpace === 'world' ? 'local' : 'world');
      } else if (key === 'escape') {
        setSelectedEntityId(null);
      } else if (selectedEntityId && transformMode === 'translate' && e.key === 'ArrowLeft') {
        e.preventDefault();
        nudgeSelectedEntity(0, -1);
      } else if (selectedEntityId && transformMode === 'translate' && e.key === 'ArrowRight') {
        e.preventDefault();
        nudgeSelectedEntity(0, 1);
      } else if (selectedEntityId && transformMode === 'translate' && e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeSelectedEntity(1, 1);
      } else if (selectedEntityId && transformMode === 'translate' && e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeSelectedEntity(1, -1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [interactionMode, isPlaying, selectedEntityId, transformMode, transformSpace, setTransformMode, setTransformSpace, setSelectedEntityId, nudgeSelectedEntity]);

  const togglePlay = () => {
    const entityCount = Object.keys(runtime.document.entities || {}).length;
    if (isPlaying) {
      logger.info('world', 'world.pause', { entityCount });
      runtime.stop();
    } else {
      logger.info('world', 'world.play', { entityCount });
      runtime.start();
      if (interactionMode === 'edit') setInteractionMode('interact');
    }
    setIsPlaying(!isPlaying);
    if (!isPlaying) {
      useAppStore.getState().recordLearnerAction({ type: 'play', timestampMs: Date.now() });
    }
  };

  const handleReset = async () => {
    useAppStore.getState().recordLearnerAction({ type: 'reset', timestampMs: Date.now() });
    logger.info('world', 'world.reset', {
      entityCount: Object.keys(runtime.document.entities || {}).length,
    });
    runtime.stop();
    setIsPlaying(false);
    const store = useAppStore.getState();
    store.clearActivePointerInteraction();
    store.setHoveredEntityId(null);
    store.setIsTransforming(false);
    store.setIsDraggingEntity(false);
    store.setIsDraggingAngleHandle(false);
    store.setSelectedEntityId(null);
    store.setEditTransformPreview(null);
    store.requestCameraHome();

    // Reset means the authored initial conditions, including consumed gesture
    // affordances and springs. Reconstruct atomically rather than asking the
    // physics adapter to infer what the original document used to contain.
    if (onWorldReplace) {
      const result = await replaceWorld(runtime.getInitialDocument());
      if (result.success && result.runtime) {
        onWorldReplace(result.runtime);
        result.runtime.stop();
        const nextStore = useAppStore.getState();
        nextStore.setIsPlaying(false);
        nextStore.setInteractionMode('interact');
        nextStore.requestCameraHome();
        showToast('info', 'Lab reset', 'Initial conditions and interaction view restored.');
        return;
      }
      showToast('warning', 'Reset failed', result.errors?.join(', ') || 'The previous valid lab is still active.');
      return;
    }

    runtime.physics?.reset();
    runtime.physics?.reconcile(runtime.document);
    runtime.resetVisualizationHistory();
  };

  const changeInteractionMode = (mode: 'interact' | 'orbit' | 'edit') => {
    const store = useAppStore.getState();
    store.clearActivePointerInteraction();
    store.setHoveredEntityId(null);
    store.setIsTransforming(false);
    store.setIsDraggingEntity(false);
    store.setIsDraggingAngleHandle(false);
    if (mode === 'edit') {
      runtime.stop();
      setIsPlaying(false);
      setSceneGraphOpen(true);
    } else if (mode === 'interact' && !isPlaying) {
      runtime.start();
      setIsPlaying(true);
    }
    if (mode === 'interact' && interactionMode === 'orbit') {
      requestCameraHome();
    }
    setInteractionMode(mode);
  };





  const undo = () => runtime.commands.undo();
  const redo = () => runtime.commands.redo();

  const handleExportWorld = () => {
    try {
      const jsonStr = JSON.stringify(runtime.document, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${runtime.document.id || 'simulation'}.world.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('info', 'World Exported', `Saved "${runtime.document.name}" as JSON file.`);
    } catch (err: any) {
      showToast('warning', 'Export Failed', err?.message || 'Could not export world document.');
    }
  };

  const handleImportWorldFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const rawDoc = JSON.parse(text);
      const res = await replaceWorld(rawDoc);
      if (res.success && res.runtime) {
        if (onWorldReplace) onWorldReplace(res.runtime);
        showToast('info', 'World Imported', `Successfully loaded "${res.runtime?.document?.name || 'Simulation World'}"`);
      } else {
        showToast('warning', 'World Load Failed', res.errors?.join(', ') || 'Invalid world document structure');
      }
    } catch (err: any) {
      showToast('warning', 'Invalid World File', err?.message || 'Failed to parse JSON world document');
    }
    e.target.value = '';
  };

  const selectedEntity = selectedEntityId ? runtime.document.entities[selectedEntityId] : undefined;
  const selectedRigidBody = selectedEntity?.capabilities.find(capability => capability.type === 'physics.rigidBody');
  const selectedIsDynamic = selectedRigidBody?.type === 'physics.rigidBody' && !selectedRigidBody.isStatic;
  const selectedProjectionGesture = selectedEntity?.affordances?.find(affordance => affordance.type === 'projection-gesture');
  const selectedAngleAffordance = selectedEntity?.affordances?.find(affordance => affordance.type === 'adjust-angle');
  const selectedPaintAffordance = selectedEntity?.affordances?.find(affordance => affordance.type === 'paint-property');
  const selectedPaintEnabled = Boolean(selectedPaintAffordance) && (runtime.document.installedModules || []).some(
    installation => installation.moduleId === 'interaction.frictionPainting'
  );
  const selectedIsDirectDraggable = selectedEntity ? isDirectPhysicsDraggable(selectedEntity) : false;

  const pauseAndFrameSelected = () => {
    if (!selectedEntityId) return;
    runtime.stop();
    setIsPlaying(false);
    requestCameraFocus(selectedEntityId);
  };

  const resumePhysics = () => {
    runtime.start();
    setIsPlaying(true);
  };

  return (
    <div className="notebook-ui-overlay">
      <div className="top-bar">
        <h1>{runtime.document.name}</h1>

        {interactionMode === 'edit' && !isPlaying && (
          <div className="transform-toolbar">
            <button
              className={`transform-mode-btn ${transformMode === 'translate' ? 'active' : ''}`}
              onClick={() => setTransformMode('translate')}
              title="Move / Translate [M]"
            >
              <Move size={14} /> Move [M]
            </button>
            <button
              className={`transform-mode-btn ${transformMode === 'rotate' ? 'active' : ''}`}
              onClick={() => setTransformMode('rotate')}
              title="Rotate [E]"
            >
              <RotateCw size={14} /> Rotate [E]
            </button>
            <button
              className={`transform-mode-btn ${transformMode === 'scale' ? 'active' : ''}`}
              onClick={() => setTransformMode('scale')}
              title="Scale [S]"
            >
              <Maximize2 size={14} /> Scale [S]
            </button>

            <button
              className="transform-space-btn"
              onClick={() => setTransformSpace(transformSpace === 'world' ? 'local' : 'world')}
              title="Toggle transform orientation [Q]"
            >
              {transformSpace === 'world' ? 'World axes' : 'Local axes'} [Q]
            </button>

            <div className="divider" style={{ height: '18px', margin: '0 4px' }}></div>

            <button
              className={`snap-toggle-btn ${snapEnabled ? 'active' : ''}`}
              onClick={toggleSnapEnabled}
              title="Toggle Grid & Angle Snapping"
            >
              <Magnet size={14} /> Snap {snapEnabled ? 'ON' : 'OFF'}
            </button>

            {snapEnabled && (
              <>
                {transformMode === 'translate' && (
                  <select
                    className="snap-select"
                    value={snapTranslate}
                    onChange={(e) => setSnapTranslate(parseFloat(e.target.value))}
                    title="Translate Snap Grid Size"
                  >
                    <option value={0.1}>0.1m</option>
                    <option value={0.5}>0.5m</option>
                    <option value={1.0}>1.0m</option>
                    <option value={2.0}>2.0m</option>
                  </select>
                )}
                {transformMode === 'rotate' && (
                  <select
                    className="snap-select"
                    value={snapRotateDeg}
                    onChange={(e) => setSnapRotateDeg(parseFloat(e.target.value))}
                    title="Rotate Snap Angle Step"
                  >
                    <option value={5}>5°</option>
                    <option value={15}>15°</option>
                    <option value={45}>45°</option>
                    <option value={90}>90°</option>
                  </select>
                )}
                {transformMode === 'scale' && (
                  <select
                    className="snap-select"
                    value={snapScale}
                    onChange={(e) => setSnapScale(parseFloat(e.target.value))}
                    title="Scale Snap Step"
                  >
                    <option value={0.05}>0.05</option>
                    <option value={0.1}>0.10</option>
                    <option value={0.25}>0.25</option>
                    <option value={0.5}>0.50</option>
                  </select>
                )}
              </>
            )}

            {selectedEntityId && runtime.document.entities[selectedEntityId] && (
              <>
                <div className="divider" style={{ height: '18px', margin: '0 4px' }}></div>
                <span style={{ fontSize: '12px', color: '#60a5fa', fontWeight: 500 }}>
                  {runtime.document.entities[selectedEntityId].name || selectedEntityId}
                </span>
                <button
                  className="icon-button"
                  style={{ padding: '2px 6px', background: 'transparent' }}
                  onClick={() => setSelectedEntityId(null)}
                  title="Deselect Entity"
                >
                  <X size={14} />
                </button>
              </>
            )}
          </div>
        )}

        <div className="controls">
          <button onClick={undo} disabled={historyIndex < 0} className="icon-button" title="Undo Transaction"><Undo size={16} /></button>
          <button onClick={redo} disabled={historyIndex >= history.length - 1} className="icon-button" title="Redo Transaction"><Redo size={16} /></button>
          <div className="divider"></div>
          <button onClick={handleExportWorld} className="icon-button" title="Export Simulation (.world.json)"><Download size={16} /></button>
          <label className="icon-button" title="Import Simulation (.world.json)" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
            <Upload size={16} />
            <input type="file" accept=".json,.world.json" style={{ display: 'none' }} onChange={handleImportWorldFile} />
          </label>
          <div className="divider"></div>
          <button 
            onClick={() => {
              if (window.confirm("Publish this world to the community showcase?")) {
                import('../core/db/WorldRepository').then(({ WorldRepository }) => {
                  const author = geminiBackendConfigured ? "Worldmatica Intelligence" : "Anonymous Explorer";
                  WorldRepository.publishWorld(runtime.document, author)
                    .then(() => showToast('info', 'World Published!', 'Your world is now in the Showcase.'))
                    .catch(() => showToast('warning', 'Publish Failed', 'Failed to publish to Showcase.'));
                });
              }
            }}
            className="icon-button" 
            title="Publish to Showcase"
            style={{ color: '#10b981' }}
          >
            <Upload size={16} />
          </button>
          <div className="divider"></div>
          <button 
            onClick={async () => {
              const doc = await import('../worlds/angry-birds/angry-birds.world.json');
              const res = await replaceWorld(doc.default as any);
              if (res.success && res.runtime && onWorldReplace) {
                onWorldReplace(res.runtime);
                showToast('info', 'Loaded Angry Birds Lab', 'Pull back the bird to launch at the target tower!');
              }
            }}
            className="icon-button"
            style={{ background: '#3b82f6', width: 'auto', padding: '0 10px', gap: '6px', fontSize: '11px', fontWeight: 'bold' }}
            title="Load Angry Birds Lab"
          >
            🎯 Angry Birds Lab
          </button>
          <button 
            onClick={async () => {
              const doc = await import('../worlds/skateboard-incline/skateboard.world.json');
              const res = await replaceWorld(doc.default as any);
              if (res.success && res.runtime && onWorldReplace) {
                onWorldReplace(res.runtime);
                showToast('info', 'Loaded Incline Ramp Lab', 'Adjust ramp angle and paint surface friction!');
              }
            }}
            className="icon-button"
            style={{ background: '#10b981', width: 'auto', padding: '0 10px', gap: '6px', fontSize: '11px', fontWeight: 'bold' }}
            title="Load Incline Ramp Lab"
          >
            🛹 Incline Ramp Lab
          </button>
          <div className="divider"></div>
          <button onClick={onViewShowcase} className="icon-button" style={{ background: '#6366f1' }} title="View Showcase">
            <Sparkles size={16} />
          </button>
          <button onClick={togglePlay} className="icon-button" title={isPlaying ? "Pause Physics" : "Play Physics"}>
            {isPlaying ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <button onClick={handleReset} className="icon-button" title="Reset lab to authored initial conditions and restore the interaction view" aria-label="Reset lab to initial conditions">
            <RotateCcw size={20} />
          </button>
        </div>
      </div>

      {/* Floating Concept Parameters Panel */}
      <ConceptParametersPanel runtime={runtime} onWorldReplace={onWorldReplace} />
      <DiscoveryPromptPanel runtime={runtime} onWorldReplace={onWorldReplace} />

      {/* Lightweight learner modes: direct gestures, 3D navigation, or authored transforms. */}
      <div className={`interaction-mode-switcher interaction-mode-switcher--${interactionMode}`} aria-label="Simulation interaction mode">
        <div className="interaction-mode-switcher__buttons">
          <button className={interactionMode === 'interact' ? 'active' : ''} onClick={() => changeInteractionMode('interact')} title="Draw directly on the simulation">
            <MousePointer2 size={13} /> Interact
          </button>
          <button className={interactionMode === 'orbit' ? 'active' : ''} onClick={() => changeInteractionMode('orbit')} title="Orbit and zoom without moving objects">
            <Camera size={13} /> Orbit
          </button>
          <button className={interactionMode === 'edit' ? 'active' : ''} onClick={() => changeInteractionMode('edit')} title="Pause and precisely edit objects">
            <Wrench size={13} /> Edit
          </button>
        </div>
        <span>
          {interactionMode === 'interact'
            ? 'Draw the visible handles · scroll to zoom'
            : interactionMode === 'orbit'
              ? 'Drag to orbit · scroll to zoom · objects stay safe'
              : 'Paused · select an object and use its gizmo'}
        </span>
        <div className="interaction-mode-switcher__utilities">
          <button
            className={!isCameraAtInteractionView ? 'attention' : ''}
            onClick={requestCameraHome}
            title="Restore the front interaction plane and fit the whole lab"
            aria-label="Restore interaction view"
          >
            <Crosshair size={13} /> {isCameraAtInteractionView ? 'Front' : 'Return to front'}
          </button>
          {interactionMode === 'edit' && (
            <button
              className={sceneGraphOpen ? 'active' : ''}
              onClick={() => setSceneGraphOpen(!sceneGraphOpen)}
              title="Open the scene graph"
              aria-label="Toggle scene graph"
            >
              <ListTree size={13} /> Scene
            </button>
          )}
        </div>
      </div>

      {interactionMode === 'edit' && sceneGraphOpen && (
        <SceneGraphPanel runtime={runtime} onClose={() => setSceneGraphOpen(false)} />
      )}

      {selectedEntity && (
        <aside className={`selected-object-card ${sceneGraphOpen && interactionMode === 'edit' ? 'selected-object-card--with-scene' : ''}`} data-testid="selected-object-controls" aria-label={`Selected object: ${selectedEntity.name}`}>
          <div className="selected-object-card__header">
            <div>
              <span className="selected-object-card__eyebrow">Selected object</span>
              <strong>{selectedEntity.name}</strong>
            </div>
            <div className="selected-object-card__header-actions">
              <button
                type="button"
                onClick={() => interactionMode === 'interact' && isPlaying && selectedIsDirectDraggable
                  ? pauseAndFrameSelected()
                  : requestCameraFocus(selectedEntity.id)}
                aria-label={interactionMode === 'interact' && isPlaying && selectedIsDirectDraggable ? 'Pause and frame selected object' : 'Frame selected object'}
                title={interactionMode === 'interact' && isPlaying && selectedIsDirectDraggable ? 'Pause physics and frame this object' : 'Frame selected object'}
              >
                <Focus size={13} />
              </button>
              <span className={`selected-object-card__badge ${selectedIsDynamic ? 'dynamic' : 'fixed'}`}>
                {selectedIsDynamic ? 'movable' : 'fixed'}
              </span>
              <button type="button" onClick={() => setSelectedEntityId(null)} aria-label="Deselect object" title="Deselect object">
                <X size={14} />
              </button>
            </div>
          </div>

          <p>
            {interactionMode === 'edit'
              ? `Use the ${transformMode} handles on the object, or choose a tool below.`
              : interactionMode === 'orbit'
                ? 'Orbit and zoom are isolated from object gestures in this mode.'
                : selectedProjectionGesture
                  ? selectedProjectionGesture.feedback.instruction
                  : selectedIsDirectDraggable && !isPlaying
                    ? 'Drag to reposition this physics object, then resume the simulation.'
                  : selectedIsDynamic
                    ? 'Grab and move it live. Release to drop or gently throw it back into physics.'
                    : 'This is a fixed reference with contextual interactions.'}
          </p>

          {interactionMode === 'interact' && selectedIsDirectDraggable && isPlaying && (
            <div className="selected-object-card__affordance">Live grab · the rest of the simulation keeps running</div>
          )}

          {selectedAngleAffordance && (
            <div className="selected-object-card__affordance">{selectedAngleAffordance.feedback.instruction} using the {selectedAngleAffordance.feedback.label.toLowerCase()} handle.</div>
          )}
          {selectedPaintEnabled && (
            <div className="selected-object-card__affordance">The active brush paints directly on this surface.</div>
          )}
          {selectedProjectionGesture && (
            <div className="selected-object-card__affordance">Draw on the highlighted handle: {selectedProjectionGesture.feedback.label.toLowerCase()}.</div>
          )}

          <div className="selected-object-card__controls">
            {interactionMode === 'interact' ? (
              <>
                {selectedIsDirectDraggable && (isPlaying ? (
                  <button type="button" className="primary" onClick={pauseAndFrameSelected}>
                    <Pause size={13} /> Pause & grab
                  </button>
                ) : (
                  <button type="button" className="primary" onClick={resumePhysics}>
                    <Play size={13} /> Resume
                  </button>
                ))}
                <button type="button" onClick={() => changeInteractionMode('edit')}>
                  <Wrench size={13} /> Edit position
                </button>
              </>
            ) : interactionMode === 'orbit' ? (
              <button type="button" onClick={() => changeInteractionMode('interact')}>
                <MousePointer2 size={13} /> Interact with object
              </button>
            ) : (
              <>
                <button type="button" className={transformMode === 'translate' ? 'active' : ''} onClick={() => setTransformMode('translate')}>
                  <Move size={13} /> Move
                </button>
                <button type="button" className={transformMode === 'rotate' ? 'active' : ''} onClick={() => setTransformMode('rotate')}>
                  <RotateCw size={13} /> Rotate
                </button>
                <button type="button" className={transformMode === 'scale' ? 'active' : ''} onClick={() => setTransformMode('scale')}>
                  <Maximize2 size={13} /> Scale
                </button>
              </>
            )}
          </div>

          {interactionMode === 'edit' && !isPlaying && transformMode === 'translate' && (
            <div className="selected-object-card__nudge" aria-label="Fine move selected object">
              <span>Fine move</span>
              <button type="button" onClick={() => nudgeSelectedEntity(0, -1)} aria-label="Move selected object left">←</button>
              <button type="button" onClick={() => nudgeSelectedEntity(0, 1)} aria-label="Move selected object right">→</button>
              <button type="button" onClick={() => nudgeSelectedEntity(1, 1)} aria-label="Move selected object up">↑</button>
              <button type="button" onClick={() => nudgeSelectedEntity(1, -1)} aria-label="Move selected object down">↓</button>
            </div>
          )}

          {interactionMode === 'edit' && !isPlaying && transformMode === 'rotate' && (
            <div className="selected-object-card__nudge" aria-label="Rotate selected object around screen axis">
              <span>Rotate Z · {snapEnabled ? `${snapRotateDeg}°` : '5°'}</span>
              <button type="button" onClick={() => rotateSelectedEntity(-1)} aria-label="Rotate selected object counter-clockwise">↺</button>
              <button type="button" onClick={() => rotateSelectedEntity(1)} aria-label="Rotate selected object clockwise">↻</button>
            </div>
          )}

          {interactionMode === 'edit' && !isPlaying && transformMode === 'scale' && (
            <div className="selected-object-card__nudge" aria-label="Scale selected object uniformly">
              <span>Uniform scale · {snapEnabled ? snapScale : 0.05}</span>
              <button type="button" onClick={() => scaleSelectedEntity(-1)} aria-label="Scale selected object down">−</button>
              <button type="button" onClick={() => scaleSelectedEntity(1)} aria-label="Scale selected object up">+</button>
            </div>
          )}

          <small>
            {interactionMode === 'orbit'
              ? 'Drag empty space to orbit · scroll to zoom'
              : interactionMode === 'interact'
                ? 'Visible handles affect the lesson · click empty space to deselect'
                : `Click empty space to deselect · ${transformSpace} axes${transformMode === 'translate' ? ' · arrow keys fine move' : ''}`}
          </small>
        </aside>
      )}


      <div className="side-panel-toggles">
        <button
          onClick={() => setActivePanel(activePanel === 'mastery' ? 'none' : 'mastery')}
          style={{ background: activePanel === 'mastery' ? '#075985' : '#222', color: 'white' }}
          aria-pressed={activePanel === 'mastery'}
          title="Open the guided mastery loop without leaving the sandbox"
        >
          <GraduationCap size={20} /> Learning
        </button>
        <button 
          onClick={() => setActivePanel(activePanel === 'modules' ? 'none' : 'modules')}
          style={{ background: activePanel === 'modules' ? '#444' : '#222', color: 'white', border: '1px solid #444', padding: '8px 16px', borderRadius: '4px', cursor: 'pointer' }}>
          Modules
        </button>
        <button 
          onClick={() => setActivePanel(activePanel === 'diagnostics' ? 'none' : 'diagnostics')}
          style={{ background: activePanel === 'diagnostics' ? '#444' : '#222', color: 'white', border: '1px solid #444', padding: '8px 16px', borderRadius: '4px', cursor: 'pointer' }}>
          Diagnostics
        </button>
        <button 
          onClick={toggleShowVectors}
          style={{ background: showVectors ? '#0284c7' : '#222', color: 'white', border: '1px solid #444', padding: '8px 16px', borderRadius: '4px', cursor: 'pointer' }}>
          3D Vectors {showVectors ? 'ON' : 'OFF'}
        </button>
        <div style={{ flex: 1 }} />
        <button onClick={() => setActivePanel(activePanel === 'tree' ? 'none' : 'tree')}>
          <History size={20} /> Contributions
        </button>
        <button onClick={() => setActivePanel(activePanel === 'observables' ? 'none' : 'observables')}>
          <BarChart2 size={20} /> Observables
        </button>
        <button onClick={() => setActivePanel(activePanel === 'github' ? 'none' : 'github')} style={{ background: activePanel === 'github' ? '#2563eb' : '#222', color: 'white' }}>
          <GitBranch size={20} /> GitHub
        </button>
        <button className="ai-btn" onClick={() => setActivePanel(activePanel === 'ai' ? 'none' : 'ai')}>
          <Bot size={20} /> AI Creator
        </button>
      </div>

      {activePanel === 'modules' && (
        <div className="panel right-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h3 style={{ margin: 0 }}>Modules & Capabilities</h3>
          </div>
          
          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', borderBottom: '1px solid #333', paddingBottom: '8px' }}>
            <button
              onClick={() => setModuleTab('installed')}
              style={{
                background: moduleTab === 'installed' ? '#444' : '#222',
                color: moduleTab === 'installed' ? '#fff' : '#aaa',
                border: '1px solid #444',
                padding: '6px 12px',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 'bold'
              }}>
              Installed ({installedModules.length})
            </button>
            <button
              onClick={() => setModuleTab('available')}
              style={{
                background: moduleTab === 'available' ? '#444' : '#222',
                color: moduleTab === 'available' ? '#fff' : '#aaa',
                border: '1px solid #444',
                padding: '6px 12px',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 'bold'
              }}>
              All Available Catalog ({Object.keys(ModuleRegistry).length})
            </button>
          </div>

          {moduleTab === 'installed' ? (
            installedModules.length === 0 ? (
              <div style={{ color: '#888', padding: '10px 0' }}>No external modules installed yet. Switch to "All Available Catalog" tab or use AI Creator to install!</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {installedModules.map((m) => {
                  const isFrictionModule = m.moduleId === 'interaction.frictionPainting';
                  return (
                    <div key={m.installationId} style={{ background: '#1e1e1e', padding: '12px', borderRadius: '6px', border: '1px solid #333' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <strong style={{ color: '#88ccff' }}>{m.moduleId}</strong>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '11px', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '2px 8px', borderRadius: '12px', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                          <input
                            type="checkbox"
                            checked={true}
                            aria-label={`Uninstall ${m.moduleId}`}
                            onChange={(e) => {
                              if (!e.target.checked) {
                                runtime.dispatchCommand({
                                  type: 'module.uninstall',
                                  installationId: m.installationId
                                });
                                setInstalledModules([...(runtime.document.installedModules || [])]);
                              }
                            }}
                            style={{ accentColor: '#10b981', cursor: 'pointer' }}
                          />
                          Active
                        </label>
                      </div>
                      
                      <div style={{ fontSize: '12px', color: '#aaa', marginBottom: '8px' }}>
                        Bindings: {JSON.stringify(m.bindings)}
                      </div>

                      {isFrictionModule && <FrictionPainterWidget />}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {(Object.values(ModuleRegistry) as any[]).map((def) => {
                const installation = installedModules.find(m => m.moduleId === def.id);
                const isInstalled = !!installation;

                return (
                  <div key={def.id} style={{ background: isInstalled ? '#1a241e' : '#1a1a1a', padding: '12px', borderRadius: '6px', border: isInstalled ? '1px solid #2e7d32' : '1px solid #333' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <strong style={{ color: isInstalled ? '#81c784' : '#ffffff' }}>{def.id}</strong>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '11px', color: isInstalled ? '#10b981' : '#aaa', background: isInstalled ? 'rgba(16, 185, 129, 0.15)' : '#222', padding: '2px 8px', borderRadius: '12px', border: '1px solid #444' }}>
                        <input
                          type="checkbox"
                          checked={isInstalled}
                          aria-label={`${isInstalled ? 'Uninstall' : 'Install'} ${def.id}`}
                          onChange={(e) => {
                            if (e.target.checked && !isInstalled) {
                              const docEntities = Object.values(runtime.document.entities);
                              const surfaceEntity = docEntities.find(e => e.capabilities.some(c => c.type === 'hasSurface' || c.type === 'surface.frictionMap'))?.id || 'ramp-1';
                              const movableEntity = docEntities.find(e => e.capabilities.some(c => c.type === 'hasMass' || c.type === 'hasVelocity'))?.id || 'skateboard-1';

                              const defaultBindings: Record<string, string> = 
                                def.id === "interaction.frictionPainting" ? { target: surfaceEntity } : 
                                def.id === "environment.inclinedPlane" ? { ramp: surfaceEntity } : 
                                { entity: movableEntity, target: movableEntity };
                              
                              runtime.dispatchCommand({
                                type: 'module.install',
                                moduleId: def.id,
                                moduleVersion: def.version,
                                bindings: defaultBindings
                              });
                            } else if (!e.target.checked && installation) {
                              runtime.dispatchCommand({
                                type: 'module.uninstall',
                                installationId: installation.installationId
                              });
                            }
                            setInstalledModules([...(runtime.document.installedModules || [])]);
                          }}
                          style={{ accentColor: '#10b981', cursor: 'pointer' }}
                        />
                        {isInstalled ? 'Installed & Active' : 'Install / Turn On'}
                      </label>
                    </div>
                    <div style={{ fontSize: '11px', color: '#888', marginBottom: '4px' }}>
                      Category: {def.moduleClass} | v{def.version}
                    </div>
                    {def.requires && def.requires.length > 0 && (
                      <div style={{ fontSize: '10px', color: '#666' }}>
                        Requires: {def.requires.map((requirement: any) =>
                          requirement.affordance || requirement.capability
                        ).filter(Boolean).join(', ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Floating Friction Painting Brush Tool Widget when module is installed */}
      {installedModules.some(m => m.moduleId === 'interaction.frictionPainting') && activePanel !== 'modules' && (
        <div style={{
          position: 'absolute',
          bottom: '80px',
          left: '20px',
          background: 'rgba(20, 20, 25, 0.95)',
          padding: '14px 18px',
          borderRadius: '10px',
          border: '1px solid rgba(255, 255, 255, 0.2)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          color: 'white',
          zIndex: 999,
          pointerEvents: 'auto'
        }}>
          <FrictionPainterWidget />
        </div>
      )}

      {activePanel === 'tree' && (
        <div className="panel right-panel">
          <h3>Notebook Evolution Tree</h3>
          <div className="evolution-tree">
            <div className="tree-node base-world">
              <strong>Base World</strong>
              <div className="tree-children">
                {Object.values(runtime.document.entities).map((val) => {
                  const e = val as EntityDefinition;
                  return <div key={e.id}>Entity: {e.name}</div>;
                })}
              </div>
            </div>
            {(runtime.document.installedModules || []).map((m: any) => (
              <div key={m.installationId} className="tree-node contribution">
                <div className="contribution-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span><strong>{m.author?.name || 'User/AI'}</strong> added {m.moduleId}</span>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontSize: '10px', color: '#10b981' }}>
                    <input
                      type="checkbox"
                      checked={true}
                      onChange={(e) => {
                        if (!e.target.checked) {
                          runtime.dispatchCommand({
                            type: 'module.uninstall',
                            installationId: m.installationId
                          });
                          setInstalledModules([...(runtime.document.installedModules || [])]);
                        }
                      }}
                      style={{ accentColor: '#10b981', cursor: 'pointer' }}
                    />
                    Enabled
                  </label>
                </div>
                <div className="tree-children">
                  <div>Bindings: {JSON.stringify(m.bindings)}</div>
                  {m.owns.observables.length > 0 && <div>Observables: {m.owns.observables.length}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activePanel === 'ai' && (
        <div className="ai-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setActivePanel('none'); }}>
          <div className="panel right-panel ai-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '8px' }}>
            <h3 style={{ margin: 0, border: 'none', padding: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Bot size={16} style={{ color: '#a855f7' }} /> AI Creator Assistant
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setCreatorMode(!creatorMode)}
                title={creatorMode ? "Switch to Normal Natural Language View" : "Switch to Advanced Code View"}
                style={{
                  background: creatorMode ? 'rgba(99, 102, 241, 0.25)' : 'rgba(255, 255, 255, 0.08)',
                  border: creatorMode ? '1px solid #6366f1' : '1px solid rgba(255, 255, 255, 0.15)',
                  color: creatorMode ? '#818cf8' : '#ccc',
                  borderRadius: '6px',
                  padding: '3px 6px',
                  cursor: 'pointer',
                  fontSize: '11px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Code size={12} />
                {creatorMode ? 'Code View' : 'Text Only'}
              </button>
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  onClick={clearChatHistory}
                  title="Clear Chat History"
                  style={{
                    background: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: '#f87171',
                    borderRadius: '6px',
                    padding: '3px 6px',
                    cursor: 'pointer',
                    fontSize: '11px'
                  }}
                >
                  Clear
                </button>
              )}
              <div
                title="Gemini credentials are managed only by the Worldmatica backend"
                style={{
                  background: geminiBackendConfigured ? 'rgba(16, 185, 129, 0.2)' : 'rgba(245, 158, 11, 0.18)',
                  border: geminiBackendConfigured ? '1px solid #10b981' : '1px solid #f59e0b',
                  color: geminiBackendConfigured ? '#10b981' : '#fbbf24',
                  borderRadius: '6px',
                  padding: '3px 6px',
                  fontSize: '11px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Bot size={12} />
                {geminiBackendConfigured === null
                  ? 'Checking backend…'
                  : geminiBackendConfigured ? 'Backend AI ready' : 'Backend AI unavailable'}
              </div>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                style={{
                  background: '#1e1e2e',
                  color: '#e2e8f0',
                  border: '1px solid #4f46e5',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 'bold',
                  padding: '2px 6px',
                  cursor: 'pointer'
                }}
              >
                <option value="gemini-3.6-flash">gemini-3.6-flash</option>
                <option value="gemini-3.5-flash">gemini-3.5-flash</option>
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
              </select>
              <button
                type="button"
                onClick={() => setActivePanel('none')}
                title="Close AI Creator Assistant"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#aaa',
                  cursor: 'pointer',
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div ref={chatContainerRef} style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '12px' }}>
            {chatMessages.map((msg, idx) => (
              <div key={idx} style={{ 
                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                background: msg.role === 'user' ? '#007aff' : '#27272a',
                border: msg.role === 'user' ? 'none' : '1px solid #3f3f46',
                color: msg.role === 'user' ? '#ffffff' : '#f4f4f5',
                padding: '10px 14px',
                borderRadius: msg.role === 'user' ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                maxWidth: '85%',
                fontSize: '14px',
                lineHeight: '1.4',
                textAlign: 'left'
              }}>
                <FormattedMessageContent content={msg.content} isCreatorMode={creatorMode} />
                
                {msg.commandPreview && msg.command && (
                  creatorMode ? (
                    <div className="preview-container" style={{ marginTop: '10px', background: '#000', padding: '10px', borderRadius: '6px' }}>
                      <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '6px' }}>Proposed World Action:</div>
                      <HighlightedCodeView code={JSON.stringify(msg.command, null, 2)} lang="JSON" />
                      
                      <div className="validation-status" style={{ marginTop: '8px', fontSize: '11px' }}>
                        Status: {msg.commandPreview.valid ? <span className="success" style={{color: '#44ff88'}}>Valid World Action</span> : <span className="error" style={{color: '#ff4444'}}>Invalid Action</span>}
                      </div>
                      
                      <button 
                        className="commit-btn" 
                        disabled={!msg.commandPreview.valid} 
                        onClick={() => commitAiCommand(msg.command!)}
                        style={{ 
                          marginTop: '10px', 
                          width: '100%', 
                          background: '#10b981', 
                          color: 'white', 
                          border: 'none', 
                          padding: '6px', 
                          borderRadius: '4px', 
                          cursor: msg.commandPreview.valid ? 'pointer' : 'not-allowed' 
                        }}>
                        Commit Contribution
                      </button>
                    </div>
                  ) : (
                    <div style={{ marginTop: '8px', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '8px 12px', borderRadius: '6px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#10b981', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Sparkles size={13} /> Action Auto-Applied
                      </div>
                      <div style={{ fontSize: '11px', color: '#a7f3d0', marginTop: '4px' }}>
                        {msg.command?.type ? `Executed ${msg.command.type} command.` : 'Changes successfully merged into the world.'}
                      </div>
                    </div>
                  )
                )}
                
                {msg.snapshotId && (
                  <button
                    onClick={async () => {
                      try {
                        let snapshot = await loadSnapshot(msg.snapshotId!);
                        if (!snapshot) {
                          // Fallback to Firestore cloud storage
                          snapshot = await loadSnapshotFromFirestore(msg.snapshotId!);
                        }
                        if (!snapshot) {
                           showToast('warning', 'Snapshot Missing', 'This version is no longer available in local or cloud database.');
                           window.alert('Snapshot Missing:\nThis version is no longer available in local or cloud database.');
                           return;
                        }
                        const res = await replaceWorld(snapshot);
                        if (res.success && res.runtime) {
                          if (onWorldReplace) onWorldReplace(res.runtime);
                          showToast('info', 'Version Restored', 'Successfully rolled back to this chat version.');
                          setActivePanel('none');
                        } else {
                          showToast('warning', 'Restore Failed', res.errors?.join(', ') || 'Validation error during restore.');
                          window.alert(`Restore Failed:\n${res.errors?.join(', ') || 'Validation error'}`);
                        }
                      } catch (err: any) {
                        showToast('error', 'Restore Failed', err?.message || 'Failed to load snapshot from database.');
                        window.alert(`Restore Failed:\n${err?.message || 'Failed to load snapshot from database.'}`);
                      }
                    }}
                    style={{
                      marginTop: '8px',
                      background: 'rgba(255, 255, 255, 0.1)',
                      border: '1px solid rgba(255, 255, 255, 0.2)',
                      color: 'white',
                      padding: '4px 8px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      width: 'fit-content'
                    }}
                    title="Revert the world to the state exactly after this AI action"
                  >
                    <History size={12} />
                    Load this version
                  </button>
                )}

              </div>
            ))}
            
            {isAiGenerating && (
              <div style={{ 
                alignSelf: 'flex-start',
                background: 'transparent',
                padding: '4px 14px',
                color: '#8b5cf6',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontStyle: 'italic'
              }}>
                <Bot size={14} className="animate-pulse" />
                Gemini is thinking...
              </div>
            )}

          </div>
        </div>
      </div>
    )}

      {activePanel === 'observables' && (
        <div className="panel right-panel">
          <h3>Live Observables ({observableStates.size})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '420px', overflowY: 'auto' }}>
            {Array.from(observableStates.values()).map((state: any) => {
              const def = runtime.observables.getAllObservables().get(state.id);
              const unit = def?.unit ? ` ${def.unit}` : '';
              
              const formatValue = (val: unknown): string => {
                if (typeof val === 'number') return `${val.toFixed(2)}${unit}`;
                if (Array.isArray(val)) return `[${val.map(v => typeof v === 'number' ? v.toFixed(2) : String(v)).join(', ')}]${unit}`;
                return `${String(val)}${unit}`;
              };

              const isNumeric = typeof state.value === 'number' && state.value >= 0;

              return (
                <div key={state.id} className="observable-item" style={{ background: '#1e1e1e', padding: '10px', borderRadius: '6px', border: '1px solid #333' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <label style={{ fontWeight: '600', color: '#88ccff' }}>{state.id}</label>
                    <span className="value" style={{ fontFamily: 'monospace', color: '#fff', fontWeight: 'bold' }}>
                      {formatValue(state.value)}
                    </span>
                  </div>
                  {isNumeric && (
                    <div className="bar-chart-container" style={{ background: '#2a2a2a', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                      <div 
                        className="bar-chart-fill" 
                        style={{ 
                          width: `${Math.min(100, (state.value / 50) * 100)}%`,
                          height: '100%',
                          background: state.id.includes('kinetic') ? '#5555ff' : '#44ff88',
                          transition: 'width 0.1s ease'
                        }}
                      />
                    </div>
                  )}
                  {def?.authority && (
                    <div style={{ fontSize: '10px', color: '#666', marginTop: '4px' }}>
                      Source: {def.authority}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      
      {activePanel === 'diagnostics' && (
        <div className="panel right-panel" style={{ width: '400px' }}>
          <DiagnosticsPanel runtime={runtime} />
        </div>
      )}

      {activePanel === 'admin' && (
        <AdminPanel onClose={() => setActivePanel('none')} />
      )}

      {activePanel === 'github' && (
        <GitHubSyncPanel 
          runtime={runtime} 
          onWorldReplace={onWorldReplace} 
          onClose={() => setActivePanel('none')} 
        />
      )}

      {/* Floating AI Prompt Bar */}
      <AIPromptBar runtime={runtime} onWorldReplace={onWorldReplace} selectedModel={selectedModel} />
    </div>
  );
}

function FrictionPainterWidget() {
  const { activeBrush, setActiveBrush } = useAppStore();

  const applyFriction = (val: number, color: string, label: string) => {
    setActiveBrush({ friction: val, color, label });
  };

  return (
    <div style={{ marginTop: '8px' }}>
      <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '8px', color: '#ffcc00', display: 'flex', alignItems: 'center', gap: '6px' }}>
        🖌️ 3D Surface Friction Brush UI
      </div>
      <div style={{ fontSize: '11px', color: '#ccc', marginBottom: '8px' }}>
        Active Brush: <strong style={{ color: '#88ccff' }}>{activeBrush?.label || 'Sandpaper (0.8)'}</strong>
      </div>
      <div style={{ fontSize: '10px', color: '#888', marginBottom: '8px' }}>
        (Click or drag directly on the 3D ramp surface to paint!)
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button 
          onClick={() => applyFriction(0.01, '#88ffff', 'Ice (0.01)')}
          style={{
            background: activeBrush?.friction === 0.01 ? '#0088cc' : '#222',
            color: 'white',
            border: '1px solid #444',
            padding: '6px 10px',
            borderRadius: '4px',
            cursor: 'pointer',
            fontSize: '11px'
          }}>
          🧊 Ice (0.01)
        </button>
        <button 
          onClick={() => applyFriction(0.1, '#666666', 'Wood (0.1)')}
          style={{
            background: activeBrush?.friction === 0.1 ? '#0088cc' : '#222',
            color: 'white',
            border: '1px solid #444',
            padding: '6px 10px',
            borderRadius: '4px',
            cursor: 'pointer',
            fontSize: '11px'
          }}>
          🛹 Wood (0.1)
        </button>
        <button 
          onClick={() => applyFriction(0.8, '#885522', 'Sandpaper (0.8)')}
          style={{
            background: activeBrush?.friction === 0.8 ? '#0088cc' : '#222',
            color: 'white',
            border: '1px solid #444',
            padding: '6px 10px',
            borderRadius: '4px',
            cursor: 'pointer',
            fontSize: '11px'
          }}>
        </button>
      </div>
    </div>
  );
}

function DiscoveryPromptPanel({
  runtime,
  onWorldReplace
}: {
  runtime: WorldRuntime;
  onWorldReplace?: (newRuntime: WorldRuntime) => void;
}) {
  const [prediction, setPrediction] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [evidenceText, setEvidenceText] = useState('');
  const [evidenceRecorded, setEvidenceRecorded] = useState(false);
  const [isAdapting, setIsAdapting] = useState(false);
  const [adaptationMessage, setAdaptationMessage] = useState('');
  const learningWorld = runtime.document.metadata?.learningWorld;
  const rawClosure = learningWorld && typeof learningWorld === 'object' && 'experimentClosure' in learningWorld
    ? learningWorld.experimentClosure
    : undefined;
  const parsed = ExperimentClosureSchema.safeParse(rawClosure);
  if (!parsed.success) return null;
  const closure = parsed.data;
  const rawIntent = learningWorld && typeof learningWorld === 'object' && 'intent' in learningWorld
    ? learningWorld.intent
    : undefined;
  const parsedIntent = LearningWorldIntentSchema.safeParse(rawIntent);

  const adaptExperiment = async () => {
    if (!parsedIntent.success || !onWorldReplace) {
      setAdaptationMessage('A valid learning-world intent is required to adapt this experiment.');
      return;
    }
    if (!evidenceText.trim()) {
      setAdaptationMessage('Describe what happened and why before adapting; button presses alone are not evidence.');
      return;
    }
    const store = useAppStore.getState();
    if (!evidenceRecorded) {
      store.recordLearnerObservation({ text: evidenceText.trim(), timestampMs: Date.now() });
      store.recordLearnerAction({ type: 'explanation', text: evidenceText.trim(), timestampMs: Date.now() });
      setEvidenceRecorded(true);
    }
    const episode = useAppStore.getState().learnerEpisode;
    const hasPrediction = episode.actions.some(action => action.type === 'prediction');
    const hasExperiment = episode.actions.some(action => action.type === 'parameter-change' || action.type === 'play');
    const hasExplanation = episode.actions.some(action => action.type === 'explanation');
    if (!hasPrediction || !hasExperiment || !hasExplanation) {
      setAdaptationMessage('Make a prediction, run or manipulate the world, then explain the evidence before adapting.');
      return;
    }
    setIsAdapting(true);
    setAdaptationMessage('Reading your evidence…');
    try {
      const telemetrySummary = Object.values(runtime.document.entities).flatMap(entity => entity.capabilities.flatMap(capability =>
        capability.type === 'simulation.causalModel'
          ? [JSON.stringify(runtime.causalModels.getValues(entity.id, capability.id))]
          : []
      ));
      const learnerModel = await WorldIntelligence.updateLearnerModel({
        intent: parsedIntent.data,
        episode,
        telemetrySummary
      }, {
        traceId: store.intelligenceTrace?.traceId,
        onTrace: store.appendIntelligenceStage
      });
      logger.info('ai', 'learnerModel.updated', { learnerModel, evidenceActionCount: episode.actions.length });
      const next = await WorldIntelligence.chooseNextExperiment({
        intent: parsedIntent.data,
        learnerModel
      }, {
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
        setAdaptationMessage(next.challenge);
        return;
      }
      setAdaptationMessage(`Building the next challenge: ${next.challenge}`);
      const generated = await GenerativePipeline.generateFromIntent(
        runtime.document.name,
        next.revisedIntent
      );
      if (!generated.success || !generated.document) {
        throw new Error(generated.errors?.join(' · ') || 'The next experiment could not be compiled.');
      }
      const load = await replaceWorld(generated.document);
      if (!load.success || !load.runtime) {
        throw new Error(load.errors?.join(' · ') || 'The next experiment could not be loaded.');
      }
      onWorldReplace(load.runtime);
      if (generated.intelligenceTrace) useAppStore.getState().setIntelligenceTrace(generated.intelligenceTrace);
      setAdaptationMessage(next.challenge);
    } catch (error) {
      setAdaptationMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setIsAdapting(false);
    }
  };

  return (
    <aside style={{
      position: 'absolute',
      left: '50%',
      bottom: 150,
      transform: 'translateX(-50%)',
      width: 430,
      maxWidth: 'calc(100vw - 40px)',
      background: 'rgba(2, 6, 23, 0.9)',
      border: '1px solid rgba(167, 139, 250, 0.4)',
      borderRadius: 12,
      padding: '11px 13px',
      color: '#e2e8f0',
      zIndex: 860,
      pointerEvents: 'auto',
      boxShadow: '0 12px 34px rgba(0,0,0,0.4)'
    }} data-testid="prediction-experiment-loop">
      <div style={{ fontSize: 11, fontWeight: 800, color: '#c4b5fd', marginBottom: 5 }}>Predict → change → observe</div>
      {!submitted ? (
        <>
          <div style={{ fontSize: 12, lineHeight: 1.35, marginBottom: 7 }}>{closure.predictionPrompt}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              value={prediction}
              onChange={event => setPrediction(event.target.value)}
              aria-label="Learner prediction"
              placeholder="I predict… because…"
              style={{ flex: 1, border: '1px solid #475569', borderRadius: 7, background: '#0f172a', color: '#f8fafc', padding: '6px 8px' }}
            />
            <button
              type="button"
              disabled={!prediction.trim()}
              onClick={() => {
                useAppStore.getState().recordLearnerAction({
                  type: 'prediction',
                  text: prediction.trim(),
                  timestampMs: Date.now()
                });
                setSubmitted(true);
              }}
              style={{ border: 0, borderRadius: 7, background: '#7c3aed', color: 'white', padding: '6px 10px', fontWeight: 700, cursor: 'pointer' }}
            >
              Lock prediction
            </button>
          </div>
        </>
      ) : (
        <div style={{ fontSize: 11, lineHeight: 1.45 }}>
          <strong style={{ color: '#a7f3d0' }}>Now test it:</strong> {closure.learnerManipulation}<br />
          <strong style={{ color: '#93c5fd' }}>Watch:</strong> {closure.observableEvidence}
          <input
            value={evidenceText}
            onChange={event => {
              setEvidenceText(event.target.value);
              setEvidenceRecorded(false);
            }}
            aria-label="Learner evidence explanation"
            placeholder="I observed… which suggests…"
            style={{ width: '100%', marginTop: 7, border: '1px solid #475569', borderRadius: 7, background: '#0f172a', color: '#f8fafc', padding: '6px 8px' }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7 }}>
            <button
              type="button"
              disabled={isAdapting || !parsedIntent.success}
              onClick={adaptExperiment}
              style={{ border: '1px solid #7c3aed', borderRadius: 7, background: '#4c1d95', color: 'white', padding: '5px 8px', cursor: 'pointer', fontWeight: 700 }}
            >
              {isAdapting ? 'Adapting…' : 'Use my evidence'}
            </button>
            {adaptationMessage && <span style={{ color: '#cbd5e1' }}>{adaptationMessage}</span>}
          </div>
        </div>
      )}
    </aside>
  );
}

function ConceptParametersPanel({ runtime, onWorldReplace }: { runtime: WorldRuntime; onWorldReplace?: (newRuntime: WorldRuntime) => void }) {
  const [, setTick] = useState(0);
  if (!runtime?.document) return null;
  const metadataVars = (runtime.document.metadata?.manipulableVariables as any[]) || [];
  const causalVars = Object.values(runtime.document.entities).flatMap(entity => entity.capabilities.flatMap(capability =>
    capability.type === 'simulation.causalModel'
      ? capability.parameters.map(parameter => ({
          id: parameter.id,
          name: parameter.label,
          unit: parameter.unit,
          initialValue: parameter.value,
          min: parameter.minimum,
          max: parameter.maximum,
          step: parameter.step,
          property: parameter.id,
          targetEntityId: entity.id,
          causalModelCapabilityId: capability.id
        }))
      : []
  ));
  const vars = causalVars.length > 0 ? causalVars : metadataVars;
  const articulatedAssemblies = readArticulatedAssemblyMetadata(runtime.document.metadata?.articulatedAssemblies);

  if (!Array.isArray(vars) || vars.length === 0) return null;
  if (runtime.document.metadata?.experimentStrategy === 'perturbation_comparison' && articulatedAssemblies.length >= 2) {
    return <PerturbationComparisonControls runtime={runtime} onWorldReplace={onWorldReplace} variables={vars} assemblies={articulatedAssemblies} />;
  }

  return (
    <div style={{
      position: 'absolute',
      top: '110px',
      left: '20px',
      background: 'rgba(15, 23, 42, 0.92)',
      backdropFilter: 'blur(12px)',
      border: '1px solid rgba(255, 255, 255, 0.15)',
      borderRadius: '12px',
      padding: '14px 18px',
      color: '#e2e8f0',
      minWidth: '260px',
      maxWidth: '320px',
      boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      pointerEvents: 'auto',
      zIndex: 850
    }}>
      <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#60a5fa', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
        ⚙️ Concept Parameters
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {vars.map((v, idx) => {
          if (!v) return null;
          const vKey = v.causalModelCapabilityId && v.targetEntityId
            ? `${v.targetEntityId}:${v.causalModelCapabilityId}:${v.id}`
            : v.id || `var-${idx}`;
          const numVal = Number(v.initialValue ?? 0);
          const displayVal = isNaN(numVal) 
            ? String(v.initialValue ?? '') 
            : (v.unit ? `${numVal.toFixed(2)} ${v.unit}` : String(numVal));

          return (
            <div key={vKey} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                <span style={{ color: '#cbd5e1' }}>{v.name || vKey}</span>
                <span style={{ color: '#93c5fd', fontFamily: 'monospace', fontWeight: 'bold' }}>
                  {displayVal}
                </span>
              </div>
              <input
                type="range"
                min={v.min ?? 0}
                max={v.max ?? 100}
                step={v.step ?? 0.1}
                value={isNaN(numVal) ? 1 : numVal}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setTick(t => t + 1);
                  useAppStore.getState().recordLearnerAction({
                    type: 'parameter-change',
                    parameterId: String(v.id ?? v.property),
                    value: val,
                    timestampMs: Date.now()
                  });

                  if (v.causalModelCapabilityId && v.targetEntityId) {
                    const targetEntity = runtime.document.entities[v.targetEntityId];
                    const nextCapabilities = structuredClone(targetEntity.capabilities);
                    const model = nextCapabilities.find(capability =>
                      capability.type === 'simulation.causalModel' && capability.id === v.causalModelCapabilityId
                    );
                    if (model?.type === 'simulation.causalModel') {
                      const parameter = model.parameters.find(item => item.id === v.id);
                      if (parameter) parameter.value = val;
                      runtime.dispatchCommand({
                        type: 'entity.update',
                        entityId: v.targetEntityId,
                        patch: { capabilities: nextCapabilities }
                      });
                    }
                    return;
                  }

                  v.initialValue = val;

                  if (v.property === 'gravityScale' || (v.id && String(v.id).includes('gravity')) || (v.name && String(v.name).toLowerCase().includes('gravity'))) {
                    if (runtime.document?.regimeConfig) {
                      (runtime.document.regimeConfig as any).gravity = [0, -val, 0];
                    }
                    if (runtime.physics && (runtime.physics as any).world) {
                      try {
                        (runtime.physics as any).world.gravity = { x: 0, y: -val, z: 0 };
                      } catch {}
                    }
                  }

                  if (v.targetEntityId && runtime.document?.entities?.[v.targetEntityId]) {
                    const targetEntity = runtime.document.entities[v.targetEntityId];
                    if (targetEntity && Array.isArray(targetEntity.capabilities)) {
                      if (v.property === 'massKg') {
                        const rbCap = targetEntity.capabilities.find((c: any) => c.type === 'physics.rigidBody');
                        if (rbCap && rbCap.type === 'physics.rigidBody') {
                          rbCap.massKg = val;
                        }
                      } else if (v.property === 'velocity') {
                        const rbCap = targetEntity.capabilities.find((c: any) => c.type === 'physics.rigidBody');
                        if (rbCap && rbCap.type === 'physics.rigidBody') {
                          rbCap.linearVelocity = [0, val, 0];
                        }
                        if (runtime.physics && runtime.physics.setPhysicsState) {
                          const currentState = runtime.physics.getPhysicsState ? runtime.physics.getPhysicsState(v.targetEntityId) : undefined;
                          const pos = currentState?.position || targetEntity.transform?.position || [0, 0.5, 0];
                          runtime.physics.setPhysicsState(v.targetEntityId, {
                            position: pos,
                            rotation: [0, 0, 0, 1],
                            linearVelocity: [0, val, 0],
                            angularVelocity: [0, 0, 0]
                          });
                        }
                      } else if (v.property === 'friction') {
                        const collCap = targetEntity.capabilities.find((c: any) => c.type === 'physics.collider');
                        if (collCap && collCap.type === 'physics.collider') {
                          collCap.friction = val;
                        }
                      }

                      runtime.dispatchCommand({
                        type: 'entity.update',
                        entityId: v.targetEntityId,
                        patch: { capabilities: targetEntity.capabilities }
                      });
                    }
                  }
                }}
                style={{ accentColor: '#3b82f6', width: '100%', cursor: 'pointer' }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PerturbationComparisonControls({
  runtime,
  onWorldReplace,
  variables,
  assemblies
}: {
  runtime: WorldRuntime;
  onWorldReplace?: (newRuntime: WorldRuntime) => void;
  variables: any[];
  assemblies: ArticulatedAssemblyMetadata[];
}) {
  const baseAssembly = assemblies[0];
  const comparisonAssembly = assemblies[1];
  const perturbationVariable = variables.find(variable => variable?.id === 'var_initial_angle');
  const initialRadians = Number(runtime.document.metadata?.perturbationAngleRad ?? perturbationVariable?.initialValue ?? 0.015);
  const [perturbationDegrees, setPerturbationDegrees] = useState(initialRadians * 180 / Math.PI);
  const [divergenceMeters, setDivergenceMeters] = useState(0);
  const [maxDivergenceMeters, setMaxDivergenceMeters] = useState(0);
  const [trailSamples, setTrailSamples] = useState(0);
  const [isApplying, setIsApplying] = useState(false);
  const previousTrailSamples = useRef(0);

  useEffect(() => {
    setPerturbationDegrees(initialRadians * 180 / Math.PI);
    setMaxDivergenceMeters(0);
  }, [runtime, initialRadians]);

  useEffect(() => {
    const update = () => {
      const baseBob = runtime.physics?.getTransform(baseAssembly.endEntityId);
      const basePivot = runtime.physics?.getTransform(baseAssembly.anchorEntityId);
      const variantBob = runtime.physics?.getTransform(comparisonAssembly.endEntityId);
      const variantPivot = runtime.physics?.getTransform(comparisonAssembly.anchorEntityId);
      if (baseBob && basePivot && variantBob && variantPivot) {
        const baseLocal = baseBob.position.map((value, axis) => value - basePivot.position[axis]) as [number, number, number];
        const variantLocal = variantBob.position.map((value, axis) => value - variantPivot.position[axis]) as [number, number, number];
        const divergence = Math.hypot(
          baseLocal[0] - variantLocal[0],
          baseLocal[1] - variantLocal[1],
          baseLocal[2] - variantLocal[2]
        );
        setDivergenceMeters(divergence);
        setMaxDivergenceMeters(current => Math.max(current, divergence));
      }

      const trailCapability = runtime.document.entities[baseAssembly.endEntityId]?.capabilities.find(capability => capability.type === 'visual.trajectoryTrail');
      if (trailCapability?.type === 'visual.trajectoryTrail') {
        const sampleCount = runtime.getTrajectoryHistory(baseAssembly.endEntityId, trailCapability.id).length;
        if (sampleCount === 0 && previousTrailSamples.current > 0) {
          setMaxDivergenceMeters(0);
        }
        previousTrailSamples.current = sampleCount;
        setTrailSamples(sampleCount);
      }
    };

    update();
    const interval = window.setInterval(update, 160);
    return () => window.clearInterval(interval);
  }, [baseAssembly, comparisonAssembly, runtime]);

  const replay = () => {
    runtime.stop();
    runtime.physics?.reset();
    runtime.physics?.reconcile(runtime.document);
    runtime.resetVisualizationHistory();
    runtime.start();
    useAppStore.getState().setIsPlaying(true);
    setDivergenceMeters(0);
    setMaxDivergenceMeters(0);
    setTrailSamples(0);
  };

  const applyAndReplay = async () => {
    if (!onWorldReplace || isApplying) return;
    setIsApplying(true);
    try {
      const perturbationRad = perturbationDegrees * Math.PI / 180;
      const nextDocument = withArticulatedAssemblyPerturbation(runtime.document, perturbationRad);
      const result = await replaceWorld(nextDocument);
      if (!result.success || !result.runtime) {
        throw new Error(result.errors?.join(', ') || 'Could not rebuild the experiment');
      }
      onWorldReplace(result.runtime);
    } catch (error) {
      logger.error('world', 'experiment.perturbation.fail', { errorMessage: error instanceof Error ? error.message : String(error) });
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div style={{
      position: 'absolute',
      top: '108px',
      left: '20px',
      width: '300px',
      background: 'rgba(2, 6, 23, 0.9)',
      backdropFilter: 'blur(14px)',
      border: '1px solid rgba(103, 232, 249, 0.3)',
      borderRadius: '14px',
      padding: '14px 16px',
      color: '#e2e8f0',
      boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
      pointerEvents: 'auto',
      zIndex: 850
    }} data-testid="perturbation-experiment-controls">
      <div style={{ fontSize: '14px', fontWeight: 800, marginBottom: '4px' }}>Tiny change → different future</div>
      <div style={{ fontSize: '11px', color: '#94a3b8', lineHeight: 1.4, marginBottom: '10px' }}>
        Both assemblies start almost alike. Their colored trails reveal when the motions separate.
      </div>

      <div style={{ display: 'flex', gap: '14px', fontSize: '11px', fontWeight: 700, marginBottom: '11px' }}>
        <span style={{ color: baseAssembly.color }}>● {baseAssembly.name}</span>
        <span style={{ color: comparisonAssembly.color }}>● {comparisonAssembly.name}</span>
      </div>

      <label htmlFor="chaos-perturbation" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
        <span>Initial perturbation</span>
        <strong style={{ color: '#fbbf24', fontFamily: 'monospace' }}>{perturbationDegrees.toFixed(2)}°</strong>
      </label>
      <input
        id="chaos-perturbation"
        aria-label="Initial perturbation (degrees)"
        type="range"
        min={0.1}
        max={3}
        step={0.1}
        value={perturbationDegrees}
        onChange={event => setPerturbationDegrees(Number(event.target.value))}
        style={{ width: '100%', accentColor: '#f59e0b', cursor: 'pointer' }}
      />
      <div style={{ display: 'flex', gap: '5px', marginTop: '5px' }}>
        {[0.5, 1.5, 3].map(value => (
          <button
            key={value}
            type="button"
            aria-label={`Set perturbation to ${value} degrees`}
            onClick={() => setPerturbationDegrees(value)}
            style={{
              flex: 1,
              border: perturbationDegrees === value ? '1px solid #f59e0b' : '1px solid #334155',
              background: perturbationDegrees === value ? 'rgba(245,158,11,0.18)' : 'rgba(15,23,42,0.65)',
              color: perturbationDegrees === value ? '#fbbf24' : '#94a3b8',
              borderRadius: '6px',
              padding: '3px 4px',
              fontSize: '9px',
              cursor: 'pointer'
            }}
          >
            {value.toFixed(1)}°
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', margin: '10px 0' }}>
        <div style={{ background: 'rgba(15,23,42,0.8)', padding: '7px 8px', borderRadius: '8px' }}>
          <div style={{ fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase' }}>Now different by</div>
          <div aria-label="Current trajectory divergence" style={{ fontFamily: 'monospace', color: '#f8fafc', fontWeight: 800 }}>{divergenceMeters.toFixed(2)} m</div>
        </div>
        <div style={{ background: 'rgba(15,23,42,0.8)', padding: '7px 8px', borderRadius: '8px' }}>
          <div style={{ fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase' }}>Maximum</div>
          <div aria-label="Maximum trajectory divergence" style={{ fontFamily: 'monospace', color: '#fbbf24', fontWeight: 800 }}>{maxDivergenceMeters.toFixed(2)} m</div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button type="button" onClick={replay} aria-label="Replay perturbation comparison" style={{ flex: 1, border: '1px solid #475569', background: '#172033', color: '#e2e8f0', borderRadius: '8px', padding: '7px', cursor: 'pointer', fontWeight: 700 }}>
          ↻ Replay
        </button>
        <button type="button" onClick={applyAndReplay} disabled={isApplying} aria-label="Apply perturbation and replay" style={{ flex: 1.4, border: 0, background: '#d97706', color: '#fff7ed', borderRadius: '8px', padding: '8px', cursor: isApplying ? 'wait' : 'pointer', fontWeight: 800 }}>
          {isApplying ? 'Rebuilding…' : 'Apply + Replay'}
        </button>
      </div>
      <div aria-label="Trajectory trail sample count" style={{ marginTop: '7px', fontSize: '9px', color: trailSamples > 2 ? '#6ee7b7' : '#64748b' }}>
        {trailSamples > 2 ? `● Trails recording · ${trailSamples} samples` : '○ Trails begin when motion starts'}
      </div>
    </div>
  );
}

function withArticulatedAssemblyPerturbation(document: CanonicalWorldDocument, perturbationRad: number): CanonicalWorldDocument {
  const next = structuredClone(document);
  const assemblies = readArticulatedAssemblyMetadata(next.metadata?.articulatedAssemblies);
  const targetAssembly = assemblies[1];
  if (!targetAssembly) return next;

  const anchor = next.entities[targetAssembly.anchorEntityId];
  const anchorPosition = anchor?.transform?.position;
  if (!anchorPosition) return next;

  const quaternionForZRotation = (angle: number): [number, number, number, number] => [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
  let top: [number, number, number] = [...anchorPosition];
  for (let index = 0; index < targetAssembly.linkEntityIds.length; index++) {
    const link = next.entities[targetAssembly.linkEntityIds[index]];
    const node = next.entities[targetAssembly.nodeEntityIds[index]];
    if (!link || !node) break;

    const angle = (targetAssembly.initialAnglesRad[index] ?? targetAssembly.initialAnglesRad.at(-1) ?? 0) + (index === 0 ? perturbationRad : 0);
    const bottom: [number, number, number] = [
      top[0] + Math.sin(angle) * targetAssembly.linkLengthMeters,
      top[1] - Math.cos(angle) * targetAssembly.linkLengthMeters,
      top[2]
    ];
    const rotation = { type: 'quaternion' as const, value: quaternionForZRotation(angle) };
    link.transform = {
      ...link.transform,
      position: [(top[0] + bottom[0]) / 2, (top[1] + bottom[1]) / 2, top[2]],
      rotation
    };
    node.transform = { ...node.transform, position: bottom, rotation };
    top = bottom;
  }

  next.metadata = { ...next.metadata, perturbationAngleRad: perturbationRad };
  const variables = next.metadata.manipulableVariables;
  if (Array.isArray(variables)) {
    const variable = variables.find(item => item && typeof item === 'object' && 'id' in item && item.id === 'var_initial_angle');
    if (variable && typeof variable === 'object' && 'initialValue' in variable) variable.initialValue = perturbationRad;
  }
  return next;
}
