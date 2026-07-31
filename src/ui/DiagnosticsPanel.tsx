import { WorldRuntime } from '../core/runtime/WorldRuntime';

export function DiagnosticsPanel({ runtime }: { runtime: WorldRuntime }) {
  const diagnostics = (runtime as any).diagnostics;

  if (!diagnostics) {
    return (
      <div style={{ padding: '20px', color: '#888' }}>
        No diagnostics available.
      </div>
    );
  }

  const notices = diagnostics.notices || [];
  const parity = diagnostics.parity || { valid: true, errors: [] };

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
            {notices.map((n: any, i: number) => (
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
    </div>
  );
}
