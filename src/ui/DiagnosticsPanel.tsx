import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from './store';

export function DiagnosticsPanel({ runtime }: { runtime: WorldRuntime }) {
  const diagnostics = runtime.diagnostics;
  const { intelligenceTrace, latestVisualCritic, learnerEpisode } = useAppStore();
  const notices = diagnostics?.notices || [];
  const parity = diagnostics?.parity || runtime.validateProjectionParity();
  const successfulStages = intelligenceTrace?.stages.filter(stage => stage.status === 'success') ?? [];
  const roleCalls = successfulStages.reduce<Record<string, number>>((counts, stage) => {
    const role = stage.role ?? stage.operation;
    counts[role] = (counts[role] ?? 0) + 1;
    return counts;
  }, {});
  const totalModelLatencyMs = successfulStages.reduce((total, stage) => total + stage.latencyMs, 0);
  const totalInputTokens = successfulStages.reduce((total, stage) => total + (stage.usage?.promptTokens ?? 0), 0);
  const totalOutputTokens = successfulStages.reduce((total, stage) => total + (stage.usage?.outputTokens ?? 0), 0);
  const estimatedCost = successfulStages.reduce((total, stage) => total + (stage.usage?.estimatedCostUsd ?? 0), 0);
  const hasEstimatedCost = successfulStages.some(stage => stage.usage?.estimatedCostUsd !== undefined);

  return (
    <div style={{ padding: '20px', color: '#ccc', fontFamily: 'monospace', fontSize: '12px' }}>
      <h2 style={{ color: 'white', marginTop: 0 }}>Diagnostics & Parity</h2>
      
      <div style={{ marginBottom: '20px' }}>
        <h3 style={{ color: parity.valid ? '#88ff88' : '#ff8888', borderBottom: '1px solid #444', paddingBottom: '5px' }}>
          Projection Parity: {parity.valid ? 'VALID' : 'INVALID'}
        </h3>
        {parity.errors.length > 0 ? (
          <ul style={{ color: '#ff8888', paddingLeft: '20px' }}>
            {parity.errors.map((e: string, i: number) => <li key={i}>{e}</li>)}
          </ul>
        ) : (
          <div style={{ color: '#88ff88' }}>All semantic capabilities successfully projected into adapters.</div>
        )}
      </div>

      <div>
        <h3 style={{ borderBottom: '1px solid #444', paddingBottom: '5px' }}>
          Normalization Notices ({notices.length})
        </h3>
        {notices.length > 0 ? (
          <div style={{ maxHeight: '200px', overflowY: 'auto', background: '#000', padding: '10px' }}>
            {notices.map((n, i) => (
              <div key={i} style={{ marginBottom: '10px', paddingBottom: '10px', borderBottom: '1px dashed #333' }}>
                <span style={{ color: '#88ccff' }}>[{n.operation}]</span> {n.path}
                <div style={{ color: '#666' }}>From: {JSON.stringify(n.source)}</div>
                <div style={{ color: '#aaa' }}>To: {JSON.stringify(n.result)}</div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ color: '#888' }}>No normalization required. Document is strictly canonical.</div>
        )}
      </div>

      <div style={{ marginTop: 20 }}>
        <h3 style={{ borderBottom: '1px solid #444', paddingBottom: 5 }}>World Intelligence Trace</h3>
        {!intelligenceTrace ? (
          <div style={{ color: '#888' }}>No Gemini generation trace has been recorded in this session.</div>
        ) : (
          <>
            <div>Trace: <span style={{ color: '#93c5fd' }}>{intelligenceTrace.traceId}</span></div>
            <div>Prompt: <span style={{ color: '#e2e8f0' }}>{intelligenceTrace.learnerPrompt}</span></div>
            <div>Status: <span style={{ color: intelligenceTrace.finalStatus === 'success' ? '#86efac' : '#fca5a5' }}>{intelligenceTrace.finalStatus}</span></div>
            <div>Fallback used: <strong style={{ color: intelligenceTrace.fallbackUsed ? '#fbbf24' : '#86efac' }}>{String(intelligenceTrace.fallbackUsed)}</strong></div>
            <div style={{ marginTop: 8, background: '#090f1c', border: '1px solid #243044', padding: 8, borderRadius: 6 }}>
              <div>World Designer calls: {roleCalls['world-designer'] ?? 0}</div>
              <div>Compiler calls: {roleCalls['compiler-assistant'] ?? 0}</div>
              <div>Validation-revision calls: {roleCalls['validation-reviser'] ?? 0}</div>
              <div>Visual Critic calls: {roleCalls['visual-critic'] ?? 0}</div>
              <div>Learner Modeler calls: {roleCalls['learner-modeler'] ?? 0}</div>
              <div>Experiment Director calls: {roleCalls['experiment-director'] ?? 0}</div>
              <div>Total Gemini calls: {successfulStages.length}</div>
              <div>Total model latency: {Math.round(totalModelLatencyMs)} ms</div>
              <div>Input / output tokens: {totalInputTokens} / {totalOutputTokens}</div>
              <div>Estimated cost: {hasEstimatedCost ? `$${estimatedCost.toFixed(6)}` : 'not available from provider metadata'}</div>
            </div>
            {intelligenceTrace.milestones && (
              <div style={{ marginTop: 8, background: '#090f1c', border: '1px solid #243044', padding: 8, borderRadius: 6 }}>
                <div>Semantic intent ready: {Math.round(intelligenceTrace.milestones.semanticIntentReadyMs ?? 0)} ms</div>
                <div>Executable world ready: {Math.round(intelligenceTrace.milestones.executableWorldReadyMs ?? 0)} ms</div>
                <div>First render ready: {intelligenceTrace.milestones.firstRenderReadyMs === undefined ? 'pending' : `${Math.round(intelligenceTrace.milestones.firstRenderReadyMs)} ms`}</div>
                <div>First meaningful interaction available: {intelligenceTrace.milestones.firstInteractionReadyMs === undefined ? 'pending' : `${Math.round(intelligenceTrace.milestones.firstInteractionReadyMs)} ms`}</div>
              </div>
            )}
            <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
              {intelligenceTrace.stages.map((stage, index) => (
                <details key={`${stage.operation}:${index}`} style={{ background: '#090f1c', border: '1px solid #243044', padding: 7, borderRadius: 6 }}>
                  <summary style={{ cursor: 'pointer', color: stage.status === 'success' ? '#7dd3fc' : '#fca5a5' }}>
                    {stage.operation} · {stage.model} · {Math.round(stage.latencyMs)} ms · attempt {stage.attempt}
                  </summary>
                  <div style={{ marginTop: 6, color: '#94a3b8' }}>Input: {stage.inputSummary}</div>
                  <div style={{ color: '#94a3b8' }}>Role: {stage.role ?? 'legacy'} · Request: {stage.requestType ?? 'legacy'} · Response received: {String(stage.responseReceived ?? stage.status === 'success')}</div>
                  {stage.imageInput && <div style={{ color: '#94a3b8' }}>Image input: {stage.imageInput.present ? `${stage.imageInput.mimeType} · ${stage.imageInput.encodedBytes ?? 0} bytes` : 'none'}</div>}
                  {stage.usage && <div style={{ color: '#94a3b8' }}>Tokens: {JSON.stringify(stage.usage)}</div>}
                  {stage.error && <div style={{ color: '#fca5a5' }}>{stage.error}</div>}
                  {stage.output !== undefined && (
                    <pre style={{ maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap', color: '#cbd5e1' }}>{JSON.stringify(stage.output, null, 2)}</pre>
                  )}
                </details>
              ))}
            </div>
            {intelligenceTrace.validationFailures.length > 0 && (
              <pre style={{ color: '#fca5a5', whiteSpace: 'pre-wrap' }}>{intelligenceTrace.validationFailures.join('\n')}</pre>
            )}
            {(intelligenceTrace.visualCorrectionDecisions?.length ?? 0) > 0 && (
              <pre style={{ color: '#cbd5e1', whiteSpace: 'pre-wrap' }}>{JSON.stringify(intelligenceTrace.visualCorrectionDecisions, null, 2)}</pre>
            )}
          </>
        )}
      </div>

      <div style={{ marginTop: 20 }}>
        <h3 style={{ borderBottom: '1px solid #444', paddingBottom: 5 }}>Visual Critic</h3>
        {latestVisualCritic ? (
          <>
            <div>Revision requested: <strong>{String(latestVisualCritic.shouldRevise)}</strong></div>
            <div>Convergence: {latestVisualCritic.convergenceReason}</div>
            <pre style={{ whiteSpace: 'pre-wrap', color: '#cbd5e1' }}>{JSON.stringify(latestVisualCritic.scores, null, 2)}</pre>
            {latestVisualCritic.issues.map((issue, index) => (
              <div key={index} style={{ marginTop: 5, color: issue.severity === 'blocking' ? '#f87171' : '#fbbf24' }}>
                [{issue.severity}] {issue.category}: {issue.evidence} → {issue.recommendation}
              </div>
            ))}
          </>
        ) : <div style={{ color: '#888' }}>No rendered viewport has been critiqued yet.</div>}
      </div>

      <div style={{ marginTop: 20 }}>
        <h3 style={{ borderBottom: '1px solid #444', paddingBottom: 5 }}>Learner Evidence ({learnerEpisode.actions.length} actions)</h3>
        <pre style={{ maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', color: '#cbd5e1' }}>{JSON.stringify(learnerEpisode, null, 2)}</pre>
      </div>
    </div>
  );
}
