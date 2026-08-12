import { useEffect, useState } from 'react';
import { WorldRepository } from '../core/db/WorldRepository';
import { ValidatedWorldDocument } from '../core/document/schema';

interface ShowcaseUIProps {
  onLoadWorld: (world: ValidatedWorldDocument) => void;
  onClose: () => void;
}

export function ShowcaseUI({ onLoadWorld, onClose }: ShowcaseUIProps) {
  const [worlds, setWorlds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    WorldRepository.getRecentWorlds()
      .then(fetched => setWorlds(fetched))
      .catch(err => console.error("Failed to load worlds", err))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, background: '#111', color: 'white', zIndex: 1000, overflowY: 'auto', padding: '40px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h1 style={{ margin: 0, color: '#6366f1' }}>Community Showcase</h1>
        <button onClick={onClose} style={{ padding: '8px 16px', background: '#333', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>Back to Sandbox</button>
      </div>

      <p style={{ color: '#aaa', marginBottom: '20px' }}>Explore built-in starter STEAM labs and community creations.</p>

      <h2 style={{ color: '#10b981', fontSize: '18px', marginBottom: '14px' }}>🎯 Featured STEAM Labs</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '20px', marginBottom: '40px' }}>
        <div style={{ background: '#1e293b', border: '1px solid #3b82f6', borderRadius: '8px', padding: '20px', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ margin: '0 0 8px 0', color: '#60a5fa' }}>🎯 Angry Birds Slingshot Lab</h3>
          <p style={{ fontSize: '12px', color: '#cbd5e1', margin: '0 0 16px 0', flex: 1 }}>
            Interactive 3D projectile motion lab. Pull back the elastic spring to launch the bird at target block towers!
          </p>
          <button 
            onClick={async () => {
              const doc = await import('../worlds/angry-birds/angry-birds.world.json');
              onLoadWorld(doc.default as any);
            }}
            style={{ width: '100%', padding: '10px', background: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
          >
            Load Angry Birds Lab
          </button>
        </div>

        <div style={{ background: '#1e293b', border: '1px solid #10b981', borderRadius: '8px', padding: '20px', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ margin: '0 0 8px 0', color: '#34d399' }}>🛹 Skateboard Incline Ramp</h3>
          <p style={{ fontSize: '12px', color: '#cbd5e1', margin: '0 0 16px 0', flex: 1 }}>
            Incline plane friction & kinetic energy lab. Adjust ramp angle and paint surface friction zones live.
          </p>
          <button 
            onClick={async () => {
              const doc = await import('../worlds/skateboard-incline/skateboard.world.json');
              onLoadWorld(doc.default as any);
            }}
            style={{ width: '100%', padding: '10px', background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
          >
            Load Incline Ramp Lab
          </button>
        </div>
      </div>

      <h2 style={{ color: '#818cf8', fontSize: '18px', marginBottom: '14px' }}>🌐 Community Creations</h2>


      {loading ? (
        <p>Loading published worlds...</p>
      ) : worlds.length === 0 ? (
        <div style={{ padding: '40px', background: '#222', borderRadius: '8px', textAlign: 'center' }}>
          <h3 style={{ color: '#888' }}>No worlds published yet.</h3>
          <p style={{ color: '#666' }}>Generate a cool simulation with Gemini and be the first to publish!</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '20px' }}>
          {worlds.map(w => (
            <div key={w.id} style={{ background: '#222', border: '1px solid #444', borderRadius: '8px', padding: '20px', display: 'flex', flexDirection: 'column' }}>
              <h3 style={{ margin: '0 0 10px 0', color: '#60a5fa' }}>{w.world.name || "Untitled World"}</h3>
              <p style={{ fontSize: '13px', color: '#aaa', margin: '0 0 8px 0' }}>By: <span style={{ color: '#fff' }}>{w.authorName}</span></p>
              <p style={{ fontSize: '12px', color: '#888', margin: '0 0 20px 0', flex: 1 }}>{new Date(w.publishedAt).toLocaleString()}</p>
              <button 
                onClick={() => onLoadWorld(w.world)}
                style={{ width: '100%', padding: '10px', background: '#10b981', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                Load into Sandbox
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
