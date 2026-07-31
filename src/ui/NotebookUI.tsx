import { useEffect, useState } from 'react';
import { useAppStore } from './store';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { Play, Pause, Square, BarChart2, Bot, History, Undo, Redo, Sparkles, Send } from 'lucide-react';
import { WorldCommand, CommandPreview, CommittedTransaction } from '../core/commands/schema';
import { EntityDefinition } from '../core/document/schema';
import { GeminiService } from '../core/ai/GeminiService';
import './NotebookUI.css';

interface NotebookUIProps {
  runtime: WorldRuntime;
}

export function NotebookUI({ runtime }: NotebookUIProps) {
  const { isPlaying, setIsPlaying, activePanel, setActivePanel } = useAppStore();
  const [observableStates, setObservableStates] = useState<Map<string, any>>(new Map());
  const [installedModules, setInstalledModules] = useState<any[]>(runtime.document.installedModules || []);
  const [history, setHistory] = useState<CommittedTransaction[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  
  // AI Mock State
  const [aiPreview, setAiPreview] = useState<CommandPreview | null>(null);
  const [pendingCommand, setPendingCommand] = useState<WorldCommand | null>(null);
  const [aiInputText, setAiInputText] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  useEffect(() => {
    // Subscribe to all observables dynamically
    const unsubscribeObservables = runtime.observables.subscribeAll(() => {
      setObservableStates(runtime.observables.getAllStates());
    });

    const updateHistory = () => {
      setHistory(runtime.commands.getHistory());
      setHistoryIndex(runtime.commands.getHistoryIndex());
      setInstalledModules([...(runtime.document.installedModules || [])]);
    };
    
    // Initial history sync
    updateHistory();
    const unsubscribeHistory = runtime.commands.subscribe(updateHistory);

    return () => {
      unsubscribeObservables();
      unsubscribeHistory();
    };
  }, [runtime]);

  const togglePlay = () => {
    if (isPlaying) {
      runtime.stop();
    } else {
      runtime.start();
    }
    setIsPlaying(!isPlaying);
  };

  const handleReset = () => {
    runtime.stop();
    setIsPlaying(false);
    if (runtime.physics) {
      runtime.physics.reset();
      runtime.physics.reconcile(runtime.document);
    }
  };

  const handleAskGemini = async (overridePrompt?: string) => {
    const textToSubmit = overridePrompt || aiInputText;
    if (!textToSubmit.trim()) return;

    setIsGenerating(true);
    try {
      const res = await GeminiService.processUserPrompt(textToSubmit, runtime.document);
      const preview = runtime.previewCommand(res.command);
      setPendingCommand(res.command);
      setAiPreview(preview);
    } finally {
      setIsGenerating(false);
    }
  };

  const commitAiCommand = () => {
    if (pendingCommand) {
      runtime.dispatchCommand(pendingCommand);
      setPendingCommand(null);
      setAiPreview(null);
      setInstalledModules([...(runtime.document.installedModules || [])]);
    }
  };

  const cancelAiCommand = () => {
    setPendingCommand(null);
    setAiPreview(null);
  };

  const undo = () => runtime.commands.undo();
  const redo = () => runtime.commands.redo();

  return (
    <div className="notebook-ui-overlay">
      <div className="top-bar">
        <h1>{runtime.document.name}</h1>
        <div className="controls">
          <button onClick={undo} disabled={historyIndex < 0} className="icon-button"><Undo size={16} /></button>
          <button onClick={redo} disabled={historyIndex >= history.length - 1} className="icon-button"><Redo size={16} /></button>
          <div className="divider"></div>
          <button onClick={togglePlay} className="icon-button">
            {isPlaying ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <button onClick={handleReset} className="icon-button">
            <Square size={20} />
          </button>
        </div>
      </div>

      <div className="side-panel-toggles">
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
        <div style={{ flex: 1 }} />
        <button onClick={() => setActivePanel(activePanel === 'tree' ? 'none' : 'tree')}>
          <History size={20} /> Contributions
        </button>
        <button onClick={() => setActivePanel(activePanel === 'observables' ? 'none' : 'observables')}>
          <BarChart2 size={20} /> Observables
        </button>
        <button className="ai-btn" onClick={() => setActivePanel(activePanel === 'ai' ? 'none' : 'ai')}>
          <Bot size={20} /> AI Creator
        </button>
      </div>

      {activePanel === 'modules' && (
        <div className="panel right-panel">
          <h3>Installed Modules & UI Tools</h3>
          {installedModules.length === 0 ? (
            <div style={{ color: '#888', padding: '10px 0' }}>No external modules installed yet. Use AI Creator to install modules!</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {installedModules.map((m) => {
                const isFrictionModule = m.moduleId === 'interaction.frictionPainting';
                return (
                  <div key={m.installationId} style={{ background: '#1e1e1e', padding: '12px', borderRadius: '6px', border: '1px solid #333' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <strong style={{ color: '#88ccff' }}>{m.moduleId}</strong>
                      <span style={{ fontSize: '11px', color: '#888' }}>v{m.moduleVersion}</span>
                    </div>
                    
                    <div style={{ fontSize: '12px', color: '#aaa', marginBottom: '8px' }}>
                      Bindings: {JSON.stringify(m.bindings)}
                    </div>

                    {isFrictionModule && <FrictionPainterWidget runtime={runtime} />}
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
          <FrictionPainterWidget runtime={runtime} />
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
                <div className="contribution-header">
                  <strong>{m.author?.name || 'Unknown'}</strong> added {m.moduleId}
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
        <div className="panel right-panel ai-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '8px' }}>
            <h3 style={{ margin: 0, border: 'none', padding: 0 }}>AI Creator Assistant</h3>
            <span style={{ background: 'linear-gradient(135deg, #6366f1, #a855f7)', fontSize: '10px', padding: '2px 8px', borderRadius: '12px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Sparkles size={12} /> gemini-flash-latest
            </span>
          </div>

          {!aiPreview ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '12px', color: '#aaa' }}>Ask Gemini Flash to modify the world:</label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    value={aiInputText}
                    onChange={(e) => setAiInputText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleAskGemini(); }}
                    placeholder="e.g. Allow users to paint surface friction on the ramp..."
                    style={{
                      flex: 1,
                      background: '#111',
                      border: '1px solid #444',
                      borderRadius: '6px',
                      color: 'white',
                      padding: '8px 10px',
                      fontSize: '12px',
                      outline: 'none'
                    }}
                  />
                  <button
                    onClick={() => handleAskGemini()}
                    disabled={isGenerating || !aiInputText.trim()}
                    style={{
                      background: '#6366f1',
                      border: 'none',
                      borderRadius: '6px',
                      color: 'white',
                      padding: '8px 12px',
                      cursor: isGenerating ? 'wait' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}>
                    <Send size={14} />
                  </button>
                </div>
              </div>

              <div style={{ fontSize: '11px', color: '#888' }}>Or select a preset AI prompt suggestion:</div>

              <div className="mock-actions">
                <button onClick={() => handleAskGemini("Allow users to paint surface friction on the ramp")}>
                  ✨ Gemini: "Allow users to paint friction on the ramp"
                </button>
                <button onClick={() => handleAskGemini("Add kinetic energy tracking to skateboard")}>
                  ✨ Gemini: "Track kinetic energy on skateboard"
                </button>
                <button onClick={() => handleAskGemini("Visualize 3D velocity vectors on skateboard")}>
                  ✨ Gemini: "Visualize velocity vectors"
                </button>
                <button onClick={() => handleAskGemini("Add a 3 second timing challenge")}>
                  ✨ Gemini: "Add 3s timing challenge"
                </button>
              </div>
            </div>
          ) : (
            <div className="preview-container">
              <h4>Command Preview (Generated by Gemini Flash)</h4>
              <div className="code-block">
                {JSON.stringify(pendingCommand, null, 2)}
              </div>
              
              <div className="validation-status">
                Status: {aiPreview.valid ? <span className="success">Valid Zod Canonical Schema</span> : <span className="error">Invalid</span>}
              </div>
              
              {aiPreview.conflicts.length > 0 && (
                <div className="conflicts">
                  <strong>Conflicts:</strong>
                  <ul>{aiPreview.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>
                </div>
              )}
              
              <div className="preview-details">
                <strong>Will Add:</strong>
                <ul>
                  {aiPreview.willAdd.observables.map(o => <li key={o}>Observable: {o}</li>)}
                  {aiPreview.willAdd.presentations.map(p => <li key={p}>Presentation: {p}</li>)}
                </ul>
              </div>

              <div className="action-buttons">
                <button className="cancel-btn" onClick={cancelAiCommand}>Cancel</button>
                <button className="commit-btn" disabled={!aiPreview.valid} onClick={commitAiCommand}>Commit Contribution</button>
              </div>
            </div>
          )}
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
    </div>
  );
}

function FrictionPainterWidget({ runtime }: { runtime: WorldRuntime }) {
  const { activeBrush, setActiveBrush } = useAppStore();

  const applyFriction = (val: number, color: string, label: string) => {
    const ramp = runtime.document.entities['ramp-1'] as EntityDefinition | undefined;
    const colliderCap = ramp?.capabilities?.find((c: any) => c.type === 'physics.collider');
    const oldFriction = (colliderCap && colliderCap.type === 'physics.collider') ? (colliderCap.friction ?? 0.05) : 0.05;

    setActiveBrush({ friction: val, color, label });

    runtime.dispatchCommand({
      type: 'interaction.commit',
      interactionId: 'friction-painter',
      targetEntityId: 'ramp-1',
      reads: [],
      writes: ['ramp-1.surface.frictionMap'],
      result: {
        property: 'friction',
        value: val,
        previousValue: oldFriction,
        color
      }
    });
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
          🪵 Sandpaper (0.8)
        </button>
      </div>
    </div>
  );
}
