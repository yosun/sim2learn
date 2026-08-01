import { useEffect, useState } from 'react';
import { useAppStore } from './store';
import { WorldRuntime, ModuleRegistry } from '../core/runtime/WorldRuntime';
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
  const [moduleTab, setModuleTab] = useState<'installed' | 'available'>('installed');
  const [history, setHistory] = useState<CommittedTransaction[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  
  // AI Chat State
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user'|'model', content: string, commandPreview?: CommandPreview | null, command?: WorldCommand }>>([
    { role: 'model', content: "Hello! I'm the LearnMagical AI. I can help you modify this 3D simulation. Ask me to add energy tracking, friction tools, or velocity vectors!" }
  ]);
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

    const newHistory = [...chatMessages, { role: 'user' as const, content: textToSubmit }];
    setChatMessages(newHistory);
    setAiInputText('');
    setIsGenerating(true);

    try {
      const res = await GeminiService.processUserPrompt(
        newHistory.map(m => ({ role: m.role, content: m.content })),
        runtime.document
      );
      
      let preview: CommandPreview | null = null;
      if (res.command) {
        preview = runtime.previewCommand(res.command);
      }

      setChatMessages(prev => [...prev, {
        role: 'model',
        content: res.text,
        commandPreview: preview,
        command: res.command
      }]);
    } finally {
      setIsGenerating(false);
    }
  };

  const commitAiCommand = (command: WorldCommand, msgIndex: number) => {
    runtime.dispatchCommand(command);
    setInstalledModules([...(runtime.document.installedModules || [])]);
    
    // Remove the command from the message so it can't be clicked twice
    setChatMessages(prev => {
      const next = [...prev];
      next[msgIndex] = { ...next[msgIndex], commandPreview: null, command: undefined };
      return next;
    });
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
                        Requires affordances: {def.requires.map((r: any) => r.affordance).join(', ')}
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
        <div className="panel right-panel ai-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '8px' }}>
            <h3 style={{ margin: 0, border: 'none', padding: 0 }}>AI Creator Assistant</h3>
            <span style={{ background: 'linear-gradient(135deg, #6366f1, #a855f7)', fontSize: '10px', padding: '2px 8px', borderRadius: '12px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Sparkles size={12} /> gemini-flash-latest
            </span>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '12px' }}>
            {chatMessages.map((msg, idx) => (
              <div key={idx} style={{ 
                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                background: msg.role === 'user' ? '#4f46e5' : '#1e1e1e',
                border: msg.role === 'user' ? 'none' : '1px solid #333',
                padding: '10px 14px',
                borderRadius: '8px',
                maxWidth: '85%',
                fontSize: '13px'
              }}>
                <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                
                {msg.commandPreview && msg.command && (
                  <div className="preview-container" style={{ marginTop: '10px', background: '#000', padding: '10px', borderRadius: '6px' }}>
                    <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '6px' }}>Proposed Action:</div>
                    <div className="code-block" style={{ fontSize: '10px', maxHeight: '100px', overflowY: 'auto' }}>
                      {JSON.stringify(msg.command, null, 2)}
                    </div>
                    
                    <div className="validation-status" style={{ marginTop: '8px', fontSize: '11px' }}>
                      Status: {msg.commandPreview.valid ? <span className="success" style={{color: '#44ff88'}}>Valid Canonical Schema</span> : <span className="error" style={{color: '#ff4444'}}>Invalid</span>}
                    </div>
                    
                    <button 
                      className="commit-btn" 
                      disabled={!msg.commandPreview.valid} 
                      onClick={() => commitAiCommand(msg.command!, idx)}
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
                )}
              </div>
            ))}
            {isGenerating && (
              <div style={{ alignSelf: 'flex-start', fontSize: '12px', color: '#888' }}>
                Gemini is thinking...
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                value={aiInputText}
                onChange={(e) => setAiInputText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAskGemini(); }}
                placeholder="Ask Gemini to modify the world..."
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
            
            {chatMessages.length <= 1 && (
              <div className="mock-actions" style={{ marginTop: '8px' }}>
                <button onClick={() => handleAskGemini("Allow users to paint surface friction on the ramp")}>
                  ✨ "Paint friction on ramp"
                </button>
                <button onClick={() => handleAskGemini("Turn off friction painting")}>
                  🛑 "Turn off friction painting"
                </button>
                <button onClick={() => handleAskGemini("Add kinetic energy tracking to skateboard")}>
                  ✨ "Track kinetic energy"
                </button>
              </div>
            )}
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
          🪵 Sandpaper (0.8)
        </button>
      </div>
    </div>
  );
}
