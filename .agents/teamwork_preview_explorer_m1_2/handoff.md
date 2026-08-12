# Handoff Report: AIPromptBar.tsx & UI Integration Design (Milestone 1 / R1)

**Agent**: Explorer 2 (UI & LLM Integration Explorer)  
**Target Milestone**: Milestone 1 (R1 - Runtime LLM Generation)  
**Working Directory**: `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m1_2/`  

---

## 1. Observation

Direct code inspection of the spatial notebook codebase reveals the following baseline UI, runtime, and AI capabilities:

### A. Current UI Panel Layout & Component Structure
- **`src/ui/NotebookUI.tsx` (Lines 116–470)**:
  - Top Bar (`.top-bar`, lines 118–131): Displays document title, history undo/redo buttons (`historyIndex`), physics play/pause toggle, and physics reset button.
  - Side Panel Toggles (`.side-panel-toggles`, lines 133–154): Absolute positioned at top right (`top: 80px`, `right: 24px`). Toggles right drawers for `modules`, `diagnostics`, `tree` (Contributions), `observables`, and `ai` (AI Creator).
  - Current AI Drawer Implementation (`activePanel === 'ai'`, lines 357–469): Rendered inside a right panel drawer (`width: 320px`). Holds inline chat message history (`chatMessages`), input box, send button, and preview cards for proposed `WorldCommand` objects with a "Commit Contribution" button.
  - State Management (`src/ui/store.ts`, lines 7–8): Uses Zustand (`useAppStore`). Active panel state is stored in `activePanel: 'none' | 'observables' | 'modules' | 'tree' | 'ai' | 'diagnostics'`.
- **`src/ui/NotebookUI.css` (Lines 1–257)**:
  - Global UI overlay container (`.notebook-ui-overlay`) uses `position: absolute; width: 100vw; height: 100vh; pointer-events: none;`. Child interactive panels explicitly set `pointer-events: auto;`.
  - Floating Friction Brush Widget (`FrictionPainterWidget`, lines 294–310): Currently floats at `bottom: 80px`, `left: 20px` when active.

### B. Current AI Service Capabilities & Limitations
- **`src/core/ai/GeminiService.ts` (Lines 17–223)**:
  - `processUserPrompt(history, document)` calls either Gemini 1.5/3.1 Flash REST API (`callGeminiAPI`) or fallback intent parser (`parseIntentFallback`).
  - Currently returns `GeminiResponse`: `{ text: string; command?: WorldCommand; reasoning?: string; suggestedAuthor?: string }`.
  - Supports generating single `WorldCommand` transactions (`type: "module.install"` or `"module.uninstall"`).
  - *Limitation*: Does not yet dispatch full Zod `WorldDocument` replacements (e.g., when the user asks "Build a rocket launch world" or "Create a lunar lander"). (Explorer 1 is extending `GeminiService.ts` to output `worldDocument?: CanonicalWorldDocument`).

### C. Runtime Command & Document Replacement Mechanisms
- **`src/core/runtime/WorldRuntime.ts`**:
  - `runtime.previewCommand(command: WorldCommand)` (lines 127–190): Validates incoming commands against canonical `WorldCommandSchema` Zod parser and checks module registry compatibility. Returns `CommandPreview` (`valid`, `willAdd`, `conflicts`, `warnings`).
  - `runtime.dispatchCommand(command: WorldCommand)` (lines 192–236): Commits valid command via `CommandBus`, updates `document.installedModules`, triggers observable registrations, and synchronizes physics adapter (`RapierPhysicsAdapter` / `FrictionMapPhysicsAdapter`).
  - `replaceWorld(raw: unknown)` (lines 458–489): Atomic world document loader pipeline. Executes Migration -> Zod Validation (`WorldDocumentAuthoringSchema`) -> Semantic Compatibility -> Normalization -> Runtime Creation -> Projection Parity Check. If validation or parity check fails, returns `{ success: false, errors }` and leaves the existing runtime completely intact (Atomic World Loading invariant).

---

## 2. Logic Chain

From these observations, we formulate the step-by-step design decisions for `AIPromptBar.tsx`:

1. **UX Problem**: The current AI interface requires opening a 320px wide right panel drawer, obscuring part of the 3D viewport. Modern spatial AI applications require a persistent, floating "Magic Prompt Bar" at the bottom center of the viewport that is always ready for quick natural language prompts.
2. **Dual-Mode AI Dispatch**:
   - **Mode A: Incremental Command Dispatch (`WorldCommand`)**: When the user requests an adjustment to the active world (e.g., "Paint friction on the ramp", "Track kinetic energy"), `AIPromptBar` preview-validates the command using `runtime.previewCommand(command)` and dispatches it via `runtime.dispatchCommand(command)`.
   - **Mode B: Atomic World Replacement (`WorldDocument`)**: When the user requests generating a completely new world (e.g., "Create a rocket thruster world", "Build a friction experiment with 3 blocks"), `GeminiService` returns a full `CanonicalWorldDocument`. `AIPromptBar` calls `replaceWorld(worldDoc)`. If successful, it invokes `onWorldReplace(newRuntime)` to swap the active runtime cleanly without page reloads.
3. **Atomic Rollback & Error Handling**:
   - If an AI-generated command fails Zod schema parsing or module binding checks, `AIPromptBar` must NOT touch runtime state. It displays a clear, formatted Error Toast Notification containing the verbatim Zod validation issue or conflict message.
   - If an AI-generated `WorldDocument` fails Zod schema parsing or projection parity checks, `replaceWorld()` returns `success: false`. `AIPromptBar` displays an Error Toast Notification with the load errors and preserves the previous runtime intact (Invariant 9: Atomic World Loading).
4. **Example Prompt Chips**:
   - First-time users need immediate visual guidance. Quick-prompt pill buttons (chips) above/below the input field allow one-click execution of key physical capabilities (friction painting, kinetic energy tracking, velocity vector arrows, challenge lens, world generation).
5. **Seamless Coexistence with Full AI Drawer**:
   - `AIPromptBar` will serve as the primary quick-input interface at bottom center. It includes a button to toggle the full AI Creator Side Panel drawer (`activePanel === 'ai'`) when deep conversation history, JSON inspection, or manual commit buttons are desired.

---

## 3. Caveats

- **Explorer 1 Dependency**: `GeminiService.ts` is being enhanced by Explorer 1 to include `worldDocument?: CanonicalWorldDocument` in `GeminiResponse`. `AIPromptBar.tsx` is designed defensively to handle both `response.command` and `response.worldDocument`.
- **Explorer 3 Dependency**: Component unit tests for `AIPromptBar.tsx` will be specified by Explorer 3 using Vitest and `@testing-library/react`.
- **Zod Schema Invariant**: All `WorldDocument` and `WorldCommand` objects must pass Zod schema validation (`WorldDocumentAuthoringSchema` / `WorldCommandSchema`). Handwritten untyped JSON mutations are strictly forbidden.

---

## 4. Conclusion & Concrete Design Specifications

We present the complete design and implementation specification for `AIPromptBar.tsx`.

### A. File Location & Module Export
- **File Path**: `src/components/AIPromptBar.tsx` (or `src/ui/AIPromptBar.tsx`)
- **CSS File**: `src/components/AIPromptBar.css` (or co-located in `src/ui/NotebookUI.css`)

### B. Props & State Interfaces

```typescript
// src/components/AIPromptBar.tsx
import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, Loader2, Bot, AlertTriangle, CheckCircle, X, Compass } from 'lucide-react';
import { WorldRuntime, replaceWorld } from '../core/runtime/WorldRuntime';
import { GeminiService, GeminiResponse } from '../core/ai/GeminiService';
import { useAppStore } from '../ui/store';
import './AIPromptBar.css';

export interface AIPromptBarProps {
  runtime: WorldRuntime;
  onWorldReplace?: (newRuntime: WorldRuntime) => void;
  className?: string;
}

export interface ToastNotification {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message: string;
  details?: string[];
  timestamp: number;
}

export interface QuickPromptOption {
  label: string;
  prompt: string;
  icon?: string;
  category?: 'command' | 'world';
}
```

### C. Standard Example Prompts Catalog

```typescript
export const DEFAULT_EXAMPLE_PROMPTS: QuickPromptOption[] = [
  {
    label: '✨ Paint Friction',
    prompt: 'Allow users to paint surface friction on the incline ramp',
    category: 'command'
  },
  {
    label: '⚡ Track Kinetic Energy',
    prompt: 'Add real-time kinetic energy tracking to skateboard',
    category: 'command'
  },
  {
    label: '🏹 Velocity Vectors',
    prompt: 'Show 3D directional velocity vector arrows on moving objects',
    category: 'command'
  },
  {
    label: '🎯 3s Challenge Lens',
    prompt: 'Add a 3-second motion challenge lens',
    category: 'command'
  },
  {
    label: '🚀 Create Rocket World',
    prompt: 'Create a new rocket launch simulation world with thruster cart and fuel mass',
    category: 'world'
  }
];
```

### D. Detailed Component Implementation Structure

```tsx
export function AIPromptBar({ runtime, onWorldReplace, className = '' }: AIPromptBarProps) {
  const { activePanel, setActivePanel } = useAppStore();
  const [promptInput, setPromptInput] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastNotification | null>(null);
  const [showExamples, setShowExamples] = useState<boolean>(true);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-dismiss toast notification after 6 seconds
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast(null);
    }, 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = (type: ToastNotification['type'], title: string, message: string, details?: string[]) => {
    setToast({
      id: Math.random().toString(36).substring(2, 9),
      type,
      title,
      message,
      details,
      timestamp: Date.now()
    });
  };

  const handlePromptSubmit = async (overridePrompt?: string) => {
    const textToSubmit = overridePrompt || promptInput;
    if (!textToSubmit.trim() || isGenerating) return;

    setIsGenerating(true);
    setToast(null);
    if (!overridePrompt) setPromptInput('');

    try {
      // 1. Build chat history context
      const history = [
        { role: 'user' as const, content: textToSubmit }
      ];

      // 2. Call GeminiService (with live API or precision fallback parser)
      const response: GeminiResponse = await GeminiService.processUserPrompt(
        history,
        runtime.document
      );

      // 3. Handle Branch A: Full World Document Replacement
      if ((response as any).worldDocument) {
        const newDoc = (response as any).worldDocument;
        showToast('info', 'Loading New World...', `Applying AI generated world document "${newDoc.name || 'Untitled'}"`);

        const loadResult = await replaceWorld(newDoc);
        if (loadResult.success && loadResult.runtime) {
          if (onWorldReplace) {
            onWorldReplace(loadResult.runtime);
          }
          showToast('success', 'World Created Successfully', `Generated and validated canonical Zod World: ${newDoc.name || 'AI World'}`);
        } else {
          showToast('error', 'World Replacement Failed', 'AI generated document failed Zod schema or projection parity check.', loadResult.errors);
        }
        return;
      }

      // 4. Handle Branch B: Incremental World Command Dispatch
      if (response.command) {
        const command = response.command;
        // Preview command against canonical Zod schema and module registry
        const preview = runtime.previewCommand(command);

        if (!preview.valid) {
          showToast('error', 'Command Validation Failed', 'Proposed action is invalid for current world state.', preview.conflicts);
          return;
        }

        // Dispatch command into runtime
        runtime.dispatchCommand(command);

        showToast(
          'success',
          'AI Action Applied',
          response.reasoning || `Successfully executed ${command.type} command.`
        );
        return;
      }

      // 5. Conversational Text Response Only
      if (response.text) {
        showToast('info', 'Gemini AI Assistant', response.text);
      }

    } catch (err: any) {
      console.error('AIPromptBar Execution Error:', err);
      showToast('error', 'AI Generation Error', err?.message || 'An unexpected error occurred while processing prompt.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handlePromptSubmit();
    }
  };

  return (
    <div className={`ai-prompt-bar-container ${className}`}>
      {/* Toast Notification Banner Overlay */}
      {toast && (
        <div className={`ai-toast-banner toast-${toast.type}`}>
          <div className="toast-icon">
            {toast.type === 'success' && <CheckCircle size={18} className="text-success" />}
            {toast.type === 'error' && <AlertTriangle size={18} className="text-error" />}
            {toast.type === 'info' && <Sparkles size={18} className="text-info" />}
          </div>
          <div className="toast-content">
            <div className="toast-title">{toast.title}</div>
            <div className="toast-message">{toast.message}</div>
            {toast.details && toast.details.length > 0 && (
              <ul className="toast-details">
                {toast.details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
          </div>
          <button className="toast-close" onClick={() => setToast(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Main Prompt Bar Outer Shell */}
      <div className={`ai-prompt-bar-shell ${isGenerating ? 'is-generating' : ''}`}>
        {/* Quick Example Prompt Chips */}
        {showExamples && !isGenerating && (
          <div className="ai-quick-chips-row">
            {DEFAULT_EXAMPLE_PROMPTS.map((opt, idx) => (
              <button
                key={idx}
                className="ai-chip-btn"
                onClick={() => handlePromptSubmit(opt.prompt)}
                title={opt.prompt}>
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Input Bar Form */}
        <div className="ai-input-wrapper">
          <div className="ai-sparkle-badge">
            {isGenerating ? (
              <Loader2 size={18} className="animate-spin text-purple" />
            ) : (
              <Sparkles size={18} className="text-sparkle" />
            )}
          </div>

          <input
            ref={inputRef}
            type="text"
            className="ai-prompt-input"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isGenerating}
            placeholder={isGenerating ? "Gemini is generating canonical Zod world state..." : "Ask AI to modify simulation, paint friction, track energy, or generate world..."}
          />

          <div className="ai-action-group">
            <button
              className="ai-submit-btn"
              onClick={() => handlePromptSubmit()}
              disabled={isGenerating || !promptInput.trim()}
              title="Submit Prompt to Gemini AI">
              {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            </button>

            <div className="ai-v-divider" />

            <button
              className={`ai-drawer-toggle-btn ${activePanel === 'ai' ? 'active' : ''}`}
              onClick={() => setActivePanel(activePanel === 'ai' ? 'none' : 'ai')}
              title="Toggle Full AI Creator Side Panel">
              <Bot size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
```

### E. CSS Styling Design (`src/components/AIPromptBar.css`)

```css
/* Container positioned floating at bottom center */
.ai-prompt-bar-container {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1000;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 680px;
  max-width: 92vw;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}

/* Toast Banner */
.ai-toast-banner {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  margin-bottom: 10px;
  padding: 12px 16px;
  border-radius: 12px;
  backdrop-filter: blur(16px);
  box-shadow: 0 8px 24px rgba(0,0,0,0.5);
  animation: slideDown 0.3s cubic-bezier(0.16, 1, 0.3, 1);
  color: #fff;
}
.toast-success {
  background: rgba(16, 185, 129, 0.18);
  border: 1px solid rgba(16, 185, 129, 0.4);
}
.toast-error {
  background: rgba(239, 68, 68, 0.18);
  border: 1px solid rgba(239, 68, 68, 0.4);
}
.toast-info {
  background: rgba(99, 102, 241, 0.18);
  border: 1px solid rgba(99, 102, 241, 0.4);
}
.toast-content { flex: 1; font-size: 12px; }
.toast-title { font-weight: 600; font-size: 13px; margin-bottom: 2px; }
.toast-message { opacity: 0.9; }
.toast-details { margin: 6px 0 0 0; padding-left: 16px; color: #ff9999; font-family: monospace; font-size: 11px; }
.toast-close { background: none; border: none; color: #aaa; cursor: pointer; padding: 2px; }
.toast-close:hover { color: #fff; }

/* Shell */
.ai-prompt-bar-shell {
  width: 100%;
  background: rgba(20, 20, 28, 0.88);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 16px;
  padding: 10px 14px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.6);
  transition: all 0.25s ease;
}
.ai-prompt-bar-shell.is-generating {
  border-color: rgba(168, 85, 247, 0.6);
  box-shadow: 0 0 20px rgba(168, 85, 247, 0.3);
}

/* Quick Chips */
.ai-quick-chips-row {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 8px;
  margin-bottom: 6px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  scrollbar-width: none;
}
.ai-quick-chips-row::-webkit-scrollbar { display: none; }
.ai-chip-btn {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #e2e8f0;
  border-radius: 12px;
  padding: 4px 10px;
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.15s ease;
}
.ai-chip-btn:hover {
  background: rgba(99, 102, 241, 0.25);
  border-color: rgba(99, 102, 241, 0.5);
  color: #fff;
}

/* Input Wrapper */
.ai-input-wrapper {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ai-sparkle-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #a855f7;
}
.ai-prompt-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: #ffffff;
  font-size: 13px;
}
.ai-prompt-input::placeholder {
  color: rgba(255, 255, 255, 0.4);
}
.ai-action-group {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ai-submit-btn {
  background: linear-gradient(135deg, #6366f1, #a855f7);
  border: none;
  color: #fff;
  border-radius: 8px;
  padding: 8px 12px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: opacity 0.2s;
}
.ai-submit-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.ai-v-divider {
  width: 1px;
  height: 20px;
  background: rgba(255, 255, 255, 0.15);
}
.ai-drawer-toggle-btn {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #cbd5e1;
  border-radius: 8px;
  padding: 7px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}
.ai-drawer-toggle-btn:hover, .ai-drawer-toggle-btn.active {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

@keyframes slideDown {
  from { opacity: 0; transform: translateY(-10px); }
  to { opacity: 1; transform: translateY(0); }
}
.animate-spin { animation: spin 1s linear infinite; }
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
```

### F. Integrating `AIPromptBar` into `NotebookUI.tsx` & `App.tsx`

1. **In `src/App.tsx`**:
   Pass a state update handler (`handleWorldReplace`) to `NotebookUI`:
   ```tsx
   export function App() {
     const [runtime, setRuntime] = useState<WorldRuntime | null>(null);
     
     const handleWorldReplace = (newRuntime: WorldRuntime) => {
       if (runtime) {
         runtime.stop();
         if (runtime.physics) runtime.physics.dispose();
       }
       setRuntime(newRuntime);
     };

     return (
       <div style={{ width: '100vw', height: '100vh', background: '#111' }}>
         <Canvas camera={{ position: [5, 5, 10], fov: 45 }}>
           <color attach="background" args={['#1a1a1a']} />
           <OrbitControls makeDefault />
           <WorldRenderer runtime={runtime} />
         </Canvas>
         <NotebookUI runtime={runtime} onWorldReplace={handleWorldReplace} />
       </div>
     );
   }
   ```

2. **In `src/ui/NotebookUI.tsx`**:
   Import `AIPromptBar` and render it at the top level of `.notebook-ui-overlay`:
   ```tsx
   import { AIPromptBar } from '../components/AIPromptBar';

   interface NotebookUIProps {
     runtime: WorldRuntime;
     onWorldReplace?: (newRuntime: WorldRuntime) => void;
   }

   export function NotebookUI({ runtime, onWorldReplace }: NotebookUIProps) {
     // ... existing hooks ...

     return (
       <div className="notebook-ui-overlay">
         {/* Top Bar & Side Toggles */}
         ...
         {/* Panels */}
         ...
         {/* Permanent Floating AI Prompt Bar */}
         <AIPromptBar runtime={runtime} onWorldReplace={onWorldReplace} />
       </div>
     );
   }
   ```

---

## 5. Verification Method

To independently verify this design during implementation (Worker & Reviewers):

1. **Schema Compliance & Unit Testing**:
   - Run Vitest: `npx vitest src/components/AIPromptBar.test.tsx`
   - Verify prompt submission produces valid Zod `WorldCommand` or `WorldDocument` instances without runtime schema errors.
2. **Build Verification**:
   - Run TypeScript typecheck: `npm run build` (`tsc -b && vite build`).
   - Confirm zero type errors or broken imports.
3. **Live Browser Visual & Interaction Verification**:
   - Launch local dev server: `npm run dev` and open in browser.
   - Verify `AIPromptBar` is rendered floating at bottom center of screen.
   - Click example chips ("Paint Friction", "Track Kinetic Energy", "Velocity Vectors").
   - Confirm loading spinner animates during request processing.
   - Confirm success toast banner appears and world updates dynamically (e.g. friction painter brush widget activates or vector arrows render).
   - Test invalid prompt or forced error condition to verify error toast banner displays detailed Zod/Parity errors without crashing the app.
