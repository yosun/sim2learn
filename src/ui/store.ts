import { create } from 'zustand';
import { WorldCommand, CommandPreview } from '../core/commands/schema';
import {
  LearnerAction,
  LearnerEpisode,
  LearnerEpisodeSchema,
  GenerationMilestones,
  IntelligenceStageTrace,
  VisualCorrectionDecision,
  WorldCriticResult,
  WorldIntelligenceTrace
} from '../core/ai/intelligenceSchemas';

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  content: string;
  timestamp: number;
  commandPreview?: CommandPreview | null;
  command?: WorldCommand;
  newWorldDocument?: any;
  snapshotId?: string;
}

export type PointerInteractionKind = 'entity-drag' | 'projection-gesture' | 'angle-handle' | 'surface-paint' | 'transform-gizmo';
export type ActivePointerInteraction = Readonly<{
  kind: PointerInteractionKind;
  entityId: string;
}>;

export type EditTransformPreview = Readonly<{
  entityId: string;
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
}>;

export type ActivePanel = 'none' | 'mastery' | 'observables' | 'modules' | 'tree' | 'ai' | 'diagnostics' | 'admin' | 'github';
export type ExperienceMode = 'learn' | 'studio';
export type LearnerPhase = 'predict' | 'experiment' | 'reflect';

interface AppState {
  experienceMode: ExperienceMode;
  setExperienceMode: (mode: ExperienceMode) => void;
  learnerPhase: LearnerPhase;
  setLearnerPhase: (phase: LearnerPhase) => void;

  selectedEntityId: string | null;
  setSelectedEntityId: (id: string | null) => void;

  hoveredEntityId: string | null;
  setHoveredEntityId: (id: string | null) => void;

  activePointerInteraction: ActivePointerInteraction | null;
  setActivePointerInteraction: (interaction: ActivePointerInteraction | null) => void;
  clearActivePointerInteraction: (kind?: PointerInteractionKind) => void;
  
  activePanel: ActivePanel;
  setActivePanel: (panel: ActivePanel) => void;
  
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;

  interactionMode: 'interact' | 'orbit' | 'edit';
  setInteractionMode: (mode: 'interact' | 'orbit' | 'edit') => void;

  cameraHomeRequestId: number;
  requestCameraHome: () => void;
  cameraFocusRequest: { entityId: string; requestId: number } | null;
  requestCameraFocus: (entityId: string) => void;
  isCameraAtInteractionView: boolean;
  setIsCameraAtInteractionView: (isHome: boolean) => void;

  sceneGraphOpen: boolean;
  setSceneGraphOpen: (open: boolean) => void;
  
  creatorMode: boolean;
  setCreatorMode: (mode: boolean) => void;

  showVectors: boolean;
  setShowVectors: (show: boolean) => void;
  toggleShowVectors: () => void;

  activeBrush: { friction: number; color: string; label: string } | null;
  setActiveBrush: (brush: { friction: number; color: string; label: string } | null) => void;

  transformMode: 'translate' | 'rotate' | 'scale';
  setTransformMode: (mode: 'translate' | 'rotate' | 'scale') => void;

  transformSpace: 'world' | 'local';
  setTransformSpace: (space: 'world' | 'local') => void;

  editTransformPreview: EditTransformPreview | null;
  setEditTransformPreview: (preview: EditTransformPreview | null) => void;

  snapEnabled: boolean;
  setSnapEnabled: (enabled: boolean) => void;
  toggleSnapEnabled: () => void;

  snapTranslate: number;
  setSnapTranslate: (val: number) => void;

  snapRotateDeg: number;
  setSnapRotateDeg: (deg: number) => void;

  snapScale: number;
  setSnapScale: (val: number) => void;

  isTransforming: boolean;
  setIsTransforming: (transforming: boolean) => void;

  // Interaction-specific flags prevent object drags and affordance handles from
  // fighting the camera or the transform gizmo.
  isDraggingAngleHandle: boolean;
  setIsDraggingAngleHandle: (dragging: boolean) => void;
  isDraggingEntity: boolean;
  setIsDraggingEntity: (dragging: boolean) => void;



  // Unified Chat History State
  chatMessages: ChatMessageItem[];
  addChatMessage: (msg: Omit<ChatMessageItem, 'id' | 'timestamp'> & { id?: string; timestamp?: number }) => void;
  setChatMessages: (messages: ChatMessageItem[]) => void;
  clearChatHistory: () => void;
  
  isAiGenerating: boolean;
  setAiGenerating: (generating: boolean) => void;

  learnerEpisode: LearnerEpisode;
  recordLearnerAction: (action: LearnerAction) => void;
  recordLearnerObservation: (observation: LearnerEpisode['observations'][number]) => void;
  recordConceptualError: (error: LearnerEpisode['conceptualErrors'][number]) => void;
  recordMasterySignal: (signal: LearnerEpisode['masterySignals'][number]) => void;
  clearLearnerEpisode: () => void;
  intelligenceTrace: WorldIntelligenceTrace | null;
  setIntelligenceTrace: (trace: WorldIntelligenceTrace | null) => void;
  appendIntelligenceStage: (stage: IntelligenceStageTrace) => void;
  updateGenerationMilestones: (milestones: Partial<GenerationMilestones>) => void;
  recordVisualCorrectionDecision: (decision: VisualCorrectionDecision) => void;
  latestVisualCritic: WorldCriticResult | null;
  setLatestVisualCritic: (critic: WorldCriticResult | null) => void;
}

const EMPTY_LEARNER_EPISODE: LearnerEpisode = {
  actions: [],
  observations: [],
  conceptualErrors: [],
  masterySignals: []
};

const loadLearnerEpisode = (): LearnerEpisode => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('WORLDMATICA_LEARNER_EPISODE') : null;
    if (raw) return LearnerEpisodeSchema.parse(JSON.parse(raw));
  } catch {}
  return structuredClone(EMPTY_LEARNER_EPISODE);
};

const saveLearnerEpisode = (episode: LearnerEpisode) => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('WORLDMATICA_LEARNER_EPISODE', JSON.stringify(episode));
    }
  } catch {}
};

const loadInitialChatHistory = (): ChatMessageItem[] => {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('SPATIAL_NOTEBOOK_CHAT_HISTORY');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch {}
  return [];
};

const saveChatHistory = (messages: ChatMessageItem[]) => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('SPATIAL_NOTEBOOK_CHAT_HISTORY', JSON.stringify(messages));
    }
  } catch {}
};

export const useAppStore = create<AppState>((set) => ({
  experienceMode: 'learn',
  setExperienceMode: (mode) => set(state => ({
    experienceMode: mode,
    activePanel: 'none',
    sceneGraphOpen: false,
    selectedEntityId: null,
    hoveredEntityId: null,
    activePointerInteraction: null,
    isTransforming: false,
    isDraggingEntity: false,
    isDraggingAngleHandle: false,
    interactionMode: mode === 'learn' && state.interactionMode === 'edit' ? 'interact' : state.interactionMode
  })),
  learnerPhase: 'predict',
  setLearnerPhase: (learnerPhase) => set({ learnerPhase }),

  selectedEntityId: null,
  setSelectedEntityId: (id) => set({ selectedEntityId: id }),

  hoveredEntityId: null,
  setHoveredEntityId: (id) => set({ hoveredEntityId: id }),

  activePointerInteraction: null,
  setActivePointerInteraction: (interaction) => set({
    activePointerInteraction: interaction,
    hoveredEntityId: interaction?.entityId ?? null
  }),
  clearActivePointerInteraction: (kind) => set(state => {
    if (kind && state.activePointerInteraction?.kind !== kind) return {};
    return { activePointerInteraction: null, hoveredEntityId: null };
  }),
  
  activePanel: 'none',
  setActivePanel: (panel) => set({ activePanel: panel }),
  
  isPlaying: false,
  setIsPlaying: (playing) => set({ isPlaying: playing }),

  interactionMode: 'interact',
  setInteractionMode: (mode) => set({ interactionMode: mode, hoveredEntityId: null }),

  cameraHomeRequestId: 0,
  requestCameraHome: () => set(state => ({
    cameraHomeRequestId: state.cameraHomeRequestId + 1,
    cameraFocusRequest: null
  })),
  cameraFocusRequest: null,
  requestCameraFocus: (entityId) => set(state => ({
    cameraFocusRequest: {
      entityId,
      requestId: (state.cameraFocusRequest?.requestId ?? 0) + 1
    }
  })),
  isCameraAtInteractionView: true,
  setIsCameraAtInteractionView: (isHome) => set({ isCameraAtInteractionView: isHome }),

  sceneGraphOpen: false,
  setSceneGraphOpen: (open) => set({ sceneGraphOpen: open }),
  
  creatorMode: false,
  setCreatorMode: (mode) => set({ creatorMode: mode }),

  showVectors: true,
  setShowVectors: (show) => set({ showVectors: show }),
  toggleShowVectors: () => set((state) => ({ showVectors: !state.showVectors })),

  activeBrush: { friction: 0.8, color: '#885522', label: 'Sandpaper (0.8)' },
  setActiveBrush: (brush) => set({ activeBrush: brush }),

  transformMode: 'translate',
  setTransformMode: (mode) => set({ transformMode: mode }),

  transformSpace: 'world',
  setTransformSpace: (space) => set({ transformSpace: space }),

  editTransformPreview: null,
  setEditTransformPreview: (preview) => set({ editTransformPreview: preview }),

  snapEnabled: true,
  setSnapEnabled: (enabled) => set({ snapEnabled: enabled }),
  toggleSnapEnabled: () => set((state) => ({ snapEnabled: !state.snapEnabled })),

  snapTranslate: 0.5,
  setSnapTranslate: (val) => set({ snapTranslate: val }),

  snapRotateDeg: 15,
  setSnapRotateDeg: (deg) => set({ snapRotateDeg: deg }),

  snapScale: 0.1,
  setSnapScale: (val) => set({ snapScale: val }),

  isTransforming: false,
  setIsTransforming: (transforming) => set({ isTransforming: transforming }),

  isDraggingAngleHandle: false,
  setIsDraggingAngleHandle: (dragging) => set({ isTransforming: dragging, isDraggingAngleHandle: dragging }),

  isDraggingEntity: false,
  setIsDraggingEntity: (dragging) => set({ isTransforming: dragging, isDraggingEntity: dragging }),



  chatMessages: loadInitialChatHistory(),
  addChatMessage: (msg) => set((state) => {
    const fullItem: ChatMessageItem = {
      id: msg.id || Math.random().toString(36).substring(2, 9),
      timestamp: msg.timestamp || Date.now(),
      role: msg.role,
      content: msg.content,
      commandPreview: msg.commandPreview,
      command: msg.command,
      newWorldDocument: msg.newWorldDocument,
      snapshotId: msg.snapshotId,
    };
    const next = [...state.chatMessages, fullItem];
    saveChatHistory(next);
    return { chatMessages: next };
  }),
  setChatMessages: (messages) => {
    set({ chatMessages: messages });
    saveChatHistory(messages);
  },
  clearChatHistory: () => {
    set({ chatMessages: [] });
    saveChatHistory([]);
  },
  isAiGenerating: false,
  setAiGenerating: (generating: boolean) => set({ isAiGenerating: generating }),
  learnerEpisode: loadLearnerEpisode(),
  recordLearnerAction: (action) => set(state => {
    const learnerEpisode = LearnerEpisodeSchema.parse({
      ...state.learnerEpisode,
      actions: [...state.learnerEpisode.actions, action].slice(-200)
    });
    saveLearnerEpisode(learnerEpisode);
    return { learnerEpisode };
  }),
  recordLearnerObservation: (observation) => set(state => {
    const learnerEpisode = LearnerEpisodeSchema.parse({
      ...state.learnerEpisode,
      observations: [...state.learnerEpisode.observations, observation].slice(-200)
    });
    saveLearnerEpisode(learnerEpisode);
    return { learnerEpisode };
  }),
  recordConceptualError: (error) => set(state => {
    const learnerEpisode = LearnerEpisodeSchema.parse({
      ...state.learnerEpisode,
      conceptualErrors: [...state.learnerEpisode.conceptualErrors, error].slice(-100)
    });
    saveLearnerEpisode(learnerEpisode);
    return { learnerEpisode };
  }),
  recordMasterySignal: (signal) => set(state => {
    const learnerEpisode = LearnerEpisodeSchema.parse({
      ...state.learnerEpisode,
      masterySignals: [...state.learnerEpisode.masterySignals, signal].slice(-100)
    });
    saveLearnerEpisode(learnerEpisode);
    return { learnerEpisode };
  }),
  clearLearnerEpisode: () => {
    const learnerEpisode = structuredClone(EMPTY_LEARNER_EPISODE);
    saveLearnerEpisode(learnerEpisode);
    set({ learnerEpisode });
  },
  intelligenceTrace: null,
  setIntelligenceTrace: (intelligenceTrace) => set({ intelligenceTrace }),
  appendIntelligenceStage: (stage) => set(state => state.intelligenceTrace ? {
    intelligenceTrace: {
      ...state.intelligenceTrace,
      stages: [...state.intelligenceTrace.stages, stage]
    }
  } : {}),
  updateGenerationMilestones: (milestones) => set(state => state.intelligenceTrace ? {
    intelligenceTrace: {
      ...state.intelligenceTrace,
      milestones: {
        promptSubmittedAt: state.intelligenceTrace.milestones?.promptSubmittedAt ?? new Date().toISOString(),
        ...state.intelligenceTrace.milestones,
        ...milestones
      }
    }
  } : {}),
  recordVisualCorrectionDecision: (decision) => set(state => state.intelligenceTrace ? {
    intelligenceTrace: {
      ...state.intelligenceTrace,
      visualCorrectionDecisions: [
        ...(state.intelligenceTrace.visualCorrectionDecisions ?? []),
        decision
      ]
    }
  } : {}),
  latestVisualCritic: null,
  setLatestVisualCritic: (latestVisualCritic) => set(state => ({
    latestVisualCritic,
    ...(latestVisualCritic && state.intelligenceTrace ? {
      intelligenceTrace: {
        ...state.intelligenceTrace,
        visualCritiques: [...state.intelligenceTrace.visualCritiques, latestVisualCritic]
      }
    } : {})
  }))
}));

if (typeof window !== 'undefined') {
  (window as typeof window & {
    __worldmaticaDiagnostics?: () => Pick<AppState,
      'intelligenceTrace' | 'latestVisualCritic' | 'learnerEpisode'>;
  }).__worldmaticaDiagnostics = () => {
    const state = useAppStore.getState();
    return {
      intelligenceTrace: state.intelligenceTrace,
      latestVisualCritic: state.latestVisualCritic,
      learnerEpisode: state.learnerEpisode
    };
  };
}
