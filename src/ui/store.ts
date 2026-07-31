import { create } from 'zustand';

interface AppState {
  selectedEntityId: string | null;
  setSelectedEntityId: (id: string | null) => void;
  
  activePanel: 'none' | 'observables' | 'modules' | 'tree' | 'ai' | 'diagnostics';
  setActivePanel: (panel: 'none' | 'observables' | 'modules' | 'tree' | 'ai' | 'diagnostics') => void;
  
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  
  creatorMode: boolean;
  setCreatorMode: (mode: boolean) => void;

  activeBrush: { friction: number; color: string; label: string } | null;
  setActiveBrush: (brush: { friction: number; color: string; label: string } | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  selectedEntityId: null,
  setSelectedEntityId: (id) => set({ selectedEntityId: id }),
  
  activePanel: 'none',
  setActivePanel: (panel) => set({ activePanel: panel }),
  
  isPlaying: false,
  setIsPlaying: (playing) => set({ isPlaying: playing }),
  
  creatorMode: false,
  setCreatorMode: (mode) => set({ creatorMode: mode }),

  activeBrush: { friction: 0.8, color: '#885522', label: 'Sandpaper (0.8)' },
  setActiveBrush: (brush) => set({ activeBrush: brush }),
}));
