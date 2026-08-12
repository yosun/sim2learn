import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Sparkles, Send, Loader2, Bot, AlertTriangle, CheckCircle, X, Pin, PinOff, Maximize2, History } from 'lucide-react';
import { WorldRuntime, replaceWorld } from '../core/runtime/WorldRuntime';
import { saveSnapshot } from '../core/db/snapshotDb';
import { saveSnapshotToFirestore } from '../core/firebase/cloudPersistence';
import { auth } from '../core/firebase/config';
import { GeminiService, GeminiResponse, calculateReadingDurationMs, isExplicitWorldCreationRequest, stripCodeBlocks } from '../core/ai/GeminiService';
import { formatConnectivityError } from '../core/ai/connectivityErrors';
import { useAppStore } from '../ui/store';
import { logger } from '../core/logging/Logger';
import { MathText } from './MathText';
import './AIPromptBar.css';

export interface AIPromptBarProps {
  runtime: WorldRuntime;
  onWorldReplace?: (newRuntime: WorldRuntime) => void;
  selectedModel?: string;
  className?: string;
}

export interface ToastNotification {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message: string;
  details?: string[];
  timestamp: number;
  durationMs: number;
  remainingMs: number;
  isPinned?: boolean;
}

export interface QuickPromptOption {
  label: string;
  prompt: string;
  category?: 'command' | 'world';
}

const DEFAULT_EXAMPLE_PROMPTS: QuickPromptOption[] = [
  {
    label: '✨ Paint Friction',
    prompt: 'Allow users to paint surface friction on the incline ramp',
    category: 'command'
  },
  {
    label: '🚀 Create Rocket World',
    prompt: 'Create a rocket launch world',
    category: 'world'
  },
  {
    label: '🌌 Orbital Velocity',
    prompt: 'Create a world to understand orbital velocity',
    category: 'world'
  },
  {
    label: '🎯 Projectile Motion',
    prompt: 'Create a world to understand projectile motion',
    category: 'world'
  },
  {
    label: '⏱️ Pendulum',
    prompt: 'Create a world to understand pendulum motion',
    category: 'world'
  },
  {
    label: '🛹 Friction Incline',
    prompt: 'Create a world to understand friction on an incline',
    category: 'world'
  },
  {
    label: '〰️ Spring Oscillator',
    prompt: 'Create a world to understand spring oscillation',
    category: 'world'
  },
  {
    label: '⛵ Buoyancy',
    prompt: 'Create a world to understand buoyancy and floating',
    category: 'world'
  },
  {
    label: '💥 Collisions',
    prompt: 'Create a world to understand elastic collisions',
    category: 'world'
  }
];

export const AIPromptBar: React.FC<AIPromptBarProps> = ({ 
  runtime, 
  onWorldReplace, 
  selectedModel = "gemini-3.6-flash",
  className = '' 
}) => {
  const { activePanel, setActivePanel, addChatMessage, chatMessages, isAiGenerating, setAiGenerating } = useAppStore();
  const [promptInput, setPromptInput] = useState<string>('');
  const [toast, setToast] = useState<ToastNotification | null>(null);
  const [isToastHovered, setIsToastHovered] = useState<boolean>(false);
  const [streamedCharCount, setStreamedCharCount] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((type: ToastNotification['type'], title: string, message: string, details?: string[]) => {
    if (activePanel === 'ai' && type !== 'error' && type !== 'warning') {
      return;
    }
    const cleanMessage = stripCodeBlocks(message) || message;
    const durationMs = calculateReadingDurationMs(cleanMessage);
    setStreamedCharCount(0);
    setToast({
      id: Math.random().toString(36).substring(2, 9),
      type,
      title,
      message: cleanMessage,
      details,
      timestamp: Date.now(),
      durationMs,
      remainingMs: durationMs,
      isPinned: false
    });
  }, [activePanel]);

  // Dynamic auto-dismiss countdown & typewriter text reveal effect
  useEffect(() => {
    if (!toast) {
      setStreamedCharCount(0);
      return;
    }

    // Typewriter character stream ticker (approx 80 WPM smooth reading flow)
    const typewriterTimer = setInterval(() => {
      setStreamedCharCount(prev => {
        if (prev < toast.message.length) {
          return prev + 2;
        }
        return prev;
      });
    }, 25);

    // Auto-dismiss countdown ticker with hover-pause & pin support
    const countdownTimer = setInterval(() => {
      if (isToastHovered || toast.isPinned) return;
      setToast(prev => {
        if (!prev) return null;
        if (prev.remainingMs <= 100) return null;
        return { ...prev, remainingMs: prev.remainingMs - 100 };
      });
    }, 100);

    return () => {
      clearInterval(typewriterTimer);
      clearInterval(countdownTimer);
    };
  }, [toast, isToastHovered]);

  // Automatically clear floating toast whenever full AI chat panel is opened
  useEffect(() => {
    if (activePanel === 'ai') {
      setToast(null);
    }
  }, [activePanel]);

  // Monitor network connectivity changes
  useEffect(() => {
    const handleOffline = () => {
      showToast(
        'warning',
        '🌐 Network Connection Lost',
        'You are currently offline. Prompts will use the local physics intent engine.'
      );
    };
    const handleOnline = () => {
      showToast(
        'info',
        '🟢 Network Restored',
        'Back online! Live Gemini AI service is active.'
      );
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [showToast]);

  const handlePromptSubmit = async (overridePrompt?: string) => {
    const textToSubmit = overridePrompt || promptInput;
    if (!textToSubmit.trim() || isAiGenerating) return;

    setAiGenerating(true);
    setToast(null);
    if (!overridePrompt) setPromptInput('');

    // Store user prompt in shared Zustand store history
    addChatMessage({ role: 'user', content: textToSubmit });

    try {
      logger.info('ai', 'ai.prompt.submit', {
        promptText: textToSubmit,
        promptLength: textToSubmit.length,
        model: selectedModel,
        isQuickPrompt: !!overridePrompt,
      });
      logger.aiPromptCount++;
      const historyForApi = [...chatMessages, { role: 'user' as const, content: textToSubmit }];

      const response: GeminiResponse = await GeminiService.processUserPrompt(
        historyForApi.map(m => ({ role: m.role, content: m.content })),
        runtime.document,
        selectedModel
      );

      const targetDoc = response.newWorldDocument || (response as any).worldDocument;
      const generatedPayload = response.command || targetDoc || { reasoning: response.reasoning };

      logger.info('ai', 'ai.response.received', {
        promptText: textToSubmit,
        responseType: targetDoc ? 'world_document' : response.command ? 'command' : 'text',
        model: selectedModel,
        commandType: response.command?.type,
        usedFallback: !response.reasoning?.includes('API'),
        payload: generatedPayload,
      });

      // Surface user-friendly connectivity notice if fallback occurred due to network/API error
      if (response.connectivityError) {
        const ce = response.connectivityError;
        showToast(
          ce.isOffline ? 'warning' : 'warning',
          ce.title,
          ce.message,
          [ce.actionHint, ...(ce.technicalDetails ? [`Technical detail: ${ce.technicalDetails}`] : [])]
        );
      }

      // Branch A: Full World Document Replacement
      if (targetDoc) {
        logger.info('ai', 'ai.response.applied', {
          promptText: textToSubmit,
          responseType: 'world_document',
          worldName: targetDoc.name,
          payload: targetDoc,
          success: true,
        });
        showToast('info', 'Loading New World...', `Applying AI generated world document "${targetDoc.name || 'Untitled'}"`);

        const loadResult = await replaceWorld(targetDoc);
        if (loadResult.success && loadResult.runtime) {
          if (onWorldReplace) {
            onWorldReplace(loadResult.runtime);
          }
          const snapshotId = crypto.randomUUID();
          await saveSnapshot(snapshotId, loadResult.runtime.document);
          if (auth.currentUser?.uid) {
            saveSnapshotToFirestore(auth.currentUser.uid, snapshotId, loadResult.runtime.document);
          }

          addChatMessage({ 
            role: 'model', 
            content: `Created new world: ${targetDoc.name || 'AI World'}`,
            snapshotId
          });
          showToast('success', 'World Created Successfully', `Generated and validated world: ${targetDoc.name || 'AI World'}`);
        } else {
          showToast('error', 'World Replacement Failed', 'The AI-generated world definition contains invalid properties or structure.', loadResult.errors);
        }
        return;
      }

      // Branch B: Incremental World Command Dispatch
      if (response.command) {
        const command = response.command;
        const preview = runtime.previewCommand(command);

        if (!preview.valid) {
          logger.warn('ai', 'ai.response.applied', {
            promptText: textToSubmit,
            responseType: 'command',
            commandType: command.type,
            payload: command,
            success: false,
            errorMessage: preview.conflicts.join(', '),
          });
          showToast('error', 'Command Validation Failed', 'Proposed action is invalid for current world state.', preview.conflicts);
          return;
        }

        logger.info('ai', 'ai.response.applied', {
          promptText: textToSubmit,
          responseType: 'command',
          commandType: command.type,
          payload: command,
          success: true,
        });
        runtime.dispatchCommand(command);

        const summaryText = response.reasoning || `Successfully executed ${command.type} command.`;
        const snapshotId = crypto.randomUUID();
        await saveSnapshot(snapshotId, runtime.document);
        if (auth.currentUser?.uid) {
          saveSnapshotToFirestore(auth.currentUser.uid, snapshotId, runtime.document);
        }

        addChatMessage({ 
          role: 'model', 
          content: summaryText, 
          commandPreview: preview, 
          command,
          snapshotId
        });

        showToast(
          'success',
          response.usedFallback ? 'AI Action Applied (Offline Fallback)' : 'AI Action Applied',
          summaryText
        );
        return;
      }

      // Branch C: Text-Only Conversational Response
      if (response.text) {
        if (isExplicitWorldCreationRequest(textToSubmit)) {
          const failureMessage = 'The creator did not produce an executable world document. Your current world was left unchanged.';
          logger.warn('ai', 'ai.response.worldContractMiss', {
            promptText: textToSubmit,
            responseType: 'text',
            textLength: response.text.length,
          });
          addChatMessage({ role: 'model', content: failureMessage });
          showToast(
            'error',
            'World Creation Failed',
            failureMessage,
            ['Try the request again; prose alone is never treated as a created world.']
          );
          return;
        }
        logger.debug('ai', 'ai.response.text', {
          textLength: response.text.length,
        });
        addChatMessage({ role: 'model', content: response.text });
        showToast('info', 'Gemini AI Assistant', response.text);
      }

    } catch (err: any) {
      const formatted = formatConnectivityError(err);
      logger.error('ai', 'ai.response.error', {
        errorType: err?.name || 'UnknownError',
        errorMessage: formatted.message,
        technicalDetails: formatted.technicalDetails,
        model: selectedModel,
        promptLength: textToSubmit.length,
      });
      showToast(
        'error',
        formatted.title,
        formatted.message,
        [formatted.actionHint, ...(formatted.technicalDetails ? [`Technical details: ${formatted.technicalDetails}`] : [])]
      );
    } finally {
      setAiGenerating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handlePromptSubmit();
    }
  };

  const toggleToastPin = () => {
    setToast(prev => prev ? { ...prev, isPinned: !prev.isPinned } : null);
  };

  const displayedMessage = toast ? toast.message.substring(0, Math.max(toast.message.length, streamedCharCount)) : '';

  return (
    <div className={`ai-prompt-bar-container ${className}`}>
      {/* Toast Notification Banner Overlay with Hover-Pause, Pin & Typewriter Pacing */}
      {toast && (
        <div 
          className={`ai-toast-banner toast-${toast.type} ${toast.isPinned ? 'is-pinned' : ''}`} 
          role="status"
          onMouseEnter={() => setIsToastHovered(true)}
          onMouseLeave={() => setIsToastHovered(false)}
        >
          <div className="toast-icon">
            {toast.type === 'success' && <CheckCircle size={18} className="text-success" />}
            {toast.type === 'error' && <AlertTriangle size={18} className="text-error" />}
            {toast.type === 'info' && <Sparkles size={18} className="text-info" />}
            {toast.type === 'warning' && <AlertTriangle size={18} className="text-warning" />}
          </div>

          <div className="toast-content">
            <div className="toast-title-row">
              <span className="toast-title">{toast.title}</span>
              {toast.isPinned && <span className="toast-pinned-badge">Pinned</span>}
            </div>
            <div className="toast-message"><MathText content={displayedMessage} /></div>
            {toast.details && toast.details.length > 0 && (
              <ul className="toast-details">
                {toast.details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="toast-actions">
            <button
              className={`toast-action-btn ${toast.isPinned ? 'active' : ''}`}
              onClick={toggleToastPin}
              title={toast.isPinned ? "Unpin notification" : "Pin notification (prevent auto-dismiss)"}
              aria-label={toast.isPinned ? "Unpin notification" : "Pin notification"}
              type="button"
            >
              {toast.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
            </button>

            <button
              className="toast-action-btn"
              onClick={() => setActivePanel('ai')}
              title="View full prompt history in AI side panel"
              aria-label="View full prompt history in AI side panel"
              type="button"
            >
              <Maximize2 size={14} />
            </button>

            <button className="toast-close" onClick={() => setToast(null)} aria-label="Close notification">
              <X size={14} />
            </button>
          </div>

          {/* Reading progress countdown bar */}
          {!toast.isPinned && (
            <div
              className="toast-progress-bar"
              style={{
                width: `${Math.max(0, Math.min(100, (toast.remainingMs / toast.durationMs) * 100))}%`
              }}
            />
          )}
        </div>
      )}

      {/* Main Prompt Bar Outer Shell */}
      <div className={`ai-prompt-bar-shell ${isAiGenerating ? 'is-generating' : ''}`}>
        {/* Quick Example Prompt Chips */}
        {!isAiGenerating && (
          <div className="ai-quick-chips-row">
            {DEFAULT_EXAMPLE_PROMPTS.map((opt, idx) => (
              <button
                key={idx}
                className="ai-chip-btn"
                onClick={() => handlePromptSubmit(opt.prompt)}
                title={opt.prompt}
                type="button">
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Input Bar Form */}
        <div className="ai-input-wrapper">
          <div className="ai-sparkle-badge">
            {isAiGenerating ? (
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
            disabled={isAiGenerating}
            placeholder={isAiGenerating ? "AI is generating & verifying 3D world state..." : "Create a world to understand... (e.g. orbital velocity, pendulum). Ask AI to modify simulation."}
            aria-label="AI Prompt Input"
          />

          <div className="ai-action-group">
            <button
              className="ai-submit-btn"
              onClick={() => handlePromptSubmit()}
              disabled={isAiGenerating || !promptInput.trim()}
              title="Submit Prompt to Gemini AI"
              aria-label="Submit Prompt to Gemini AI"
              type="button">
              {isAiGenerating ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            </button>

            <div className="ai-v-divider" />

            <button
              className="ai-drawer-toggle-btn"
              onClick={() => setActivePanel(activePanel === 'ai' ? 'none' : 'ai')}
              title="View Chat History"
              aria-label="View Chat History"
              type="button">
              <History size={18} />
            </button>

            <button
              className={`ai-drawer-toggle-btn ${activePanel === 'ai' ? 'active' : ''}`}
              onClick={() => setActivePanel(activePanel === 'ai' ? 'none' : 'ai')}
              title="Toggle Full AI Creator Side Panel"
              aria-label="Toggle Full AI Creator Side Panel"
              type="button">
              <Bot size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
