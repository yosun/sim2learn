import { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { WorldRuntime, replaceWorld } from './core/runtime/WorldRuntime';
import { WorldRenderer } from './adapters/rendering/WorldRenderer';
import { NotebookUI } from './ui/NotebookUI';
import SkateboardDocument from './worlds/skateboard-incline/skateboard.world.json';

function App() {
  const [runtime, setRuntime] = useState<WorldRuntime | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function init() {
      // Use the atomic loading pipeline
      const result = await replaceWorld(SkateboardDocument);
      
      if (result.success && result.runtime) {
        setRuntime(result.runtime);
      } else {
        setError(result.errors?.join('\n') || 'Unknown error during world load');
      }
    }
    
    init();
    
    return () => {
      if (runtime) {
        runtime.stop();
        if (runtime.physics) {
          runtime.physics.dispose();
        }
      }
    };
  }, []); // Note: in a real app with hot-reloading we might handle updates dynamically

  if (error) {
    return (
      <div style={{ color: '#ff4444', padding: 20, whiteSpace: 'pre-wrap', fontFamily: 'monospace' }}>
        <h2>World Load Failed</h2>
        {error}
      </div>
    );
  }

  if (!runtime) {
    return <div style={{ color: 'white', padding: 20 }}>Loading AI-Native Spatial Notebook...</div>;
  }

  return (
    <div style={{ width: '100vw', height: '100vh', background: '#111' }}>
      <Canvas camera={{ position: [5, 5, 10], fov: 45 }}>
        <color attach="background" args={['#1a1a1a']} />
        <OrbitControls makeDefault />
        <WorldRenderer runtime={runtime} />
      </Canvas>
      <NotebookUI runtime={runtime} />
    </div>
  );
}

export default App;
