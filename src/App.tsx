import { useEffect, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { WorldRuntime, replaceWorld } from './core/runtime/WorldRuntime';
import { WorldRenderer } from './adapters/rendering/WorldRenderer';
import { NotebookUI } from './ui/NotebookUI';
import { ShowcaseUI } from './ui/ShowcaseUI';
import { readArticulatedAssemblyMetadata, ValidatedWorldDocument } from './core/document/schema';
import { useAppStore } from './ui/store';
import angryBirdsWorldDoc from './worlds/angry-birds/angry-birds.world.json';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { transformGizmoClaimsPointer } from './adapters/input/TransformGizmoPointerGuard';
import { MasteryLoop } from './components/MasteryLoop';


function SandboxCanvas({ runtime }: { runtime: WorldRuntime }) {
  const isTransforming = useAppStore(state => state.isTransforming);
  const interactionMode = useAppStore(state => state.interactionMode);
  const setIsCameraAtInteractionView = useAppStore(state => state.setIsCameraAtInteractionView);
  const controlsRef = useRef<any>(null);
  const frame = calculateWorldCameraFrame(runtime);
  const cameraKey = `${runtime.document.id}:${String(runtime.document.metadata?.perturbationAngleRad ?? '')}:${cameraSessionId(runtime)}`;

  return (
    <Canvas
      key={cameraKey}
      gl={{ preserveDrawingBuffer: true }}
      camera={{ position: frame.position, fov: 45, near: 0.05, far: 1000 }}
      onPointerMissed={(event) => {
        const store = useAppStore.getState();
        if (!transformGizmoClaimsPointer(event) && !store.isTransforming && !store.activePointerInteraction) {
          store.setHoveredEntityId(null);
          store.setSelectedEntityId(null);
        }
      }}
    >
      <color attach="background" args={['#07111f']} />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={frame.target}
        enabled={!isTransforming && interactionMode !== 'edit'}
        enableRotate={interactionMode === 'orbit'}
        enablePan={interactionMode === 'orbit'}
        enableZoom={interactionMode !== 'edit'}
        onStart={() => setIsCameraAtInteractionView(false)}
      />
      <CameraViewController runtime={runtime} frame={frame} controlsRef={controlsRef} />
      <WorldRenderer runtime={runtime} />
    </Canvas>
  );
}

function CameraViewController({
  runtime,
  frame,
  controlsRef
}: {
  runtime: WorldRuntime;
  frame: { position: [number, number, number]; target: [number, number, number] };
  controlsRef: React.RefObject<any>;
}) {
  const { camera } = useThree();
  const cameraHomeRequestId = useAppStore(state => state.cameraHomeRequestId);
  const cameraFocusRequest = useAppStore(state => state.cameraFocusRequest);
  const setIsCameraAtInteractionView = useAppStore(state => state.setIsCameraAtInteractionView);
  const [frameX, frameY, frameZ] = frame.position;
  const [targetX, targetY, targetZ] = frame.target;

  useEffect(() => {
    camera.position.set(frameX, frameY, frameZ);
    camera.up.set(0, 1, 0);
    const controls = controlsRef.current;
    if (controls) {
      controls.target.set(targetX, targetY, targetZ);
      controls.update();
    } else {
      camera.lookAt(targetX, targetY, targetZ);
    }
    camera.updateProjectionMatrix();
    setIsCameraAtInteractionView(true);
  }, [camera, cameraHomeRequestId, controlsRef, frameX, frameY, frameZ, runtime, setIsCameraAtInteractionView, targetX, targetY, targetZ]);

  useEffect(() => {
    if (!cameraFocusRequest) return;
    const entity = runtime.document.entities[cameraFocusRequest.entityId];
    if (!entity) return;
    const transform = runtime.physics?.getTransform(entity.id);
    const target = transform?.position ?? entity.transform?.position ?? [0, 0, 0];
    const visual = entity.capabilities.find(capability => capability.type === 'visual.mesh');
    const size = visual?.type === 'visual.mesh'
      ? visual.shape.sizeMeters ?? (
          visual.shape.radiusMeters
            ? [visual.shape.radiusMeters * 2, visual.shape.radiusMeters * 2, visual.shape.radiusMeters * 2] as [number, number, number]
            : [1, 1, 1] as [number, number, number]
        )
      : [1, 1, 1] as [number, number, number];
    const distance = Math.max(3.2, Math.max(...size) * 3.2);
    camera.position.set(target[0], target[1], target[2] + distance);
    camera.up.set(0, 1, 0);
    const controls = controlsRef.current;
    if (controls) {
      controls.target.set(...target);
      controls.update();
    } else {
      camera.lookAt(...target);
    }
    camera.updateProjectionMatrix();
    setIsCameraAtInteractionView(false);
  }, [camera, cameraFocusRequest, controlsRef, runtime, setIsCameraAtInteractionView]);

  return null;
}

let nextCameraSessionId = 1;
const cameraSessionIds = new WeakMap<WorldRuntime, number>();

function cameraSessionId(runtime: WorldRuntime): number {
  const existing = cameraSessionIds.get(runtime);
  if (existing !== undefined) return existing;
  const created = nextCameraSessionId++;
  cameraSessionIds.set(runtime, created);
  return created;
}

function calculateWorldCameraFrame(runtime: WorldRuntime): {
  position: [number, number, number];
  target: [number, number, number];
} {
  const entities = Object.values(runtime.document.entities);
  const points: Array<{ position: [number, number, number]; halfSize: [number, number, number] }> = [];

  for (const entity of entities) {
    const position = entity.transform?.position || [0, 0, 0];
    const visual = entity.capabilities.find(cap => cap.type === 'visual.mesh');
    if (!visual || visual.type !== 'visual.mesh') continue;
    const size = visual.shape.sizeMeters || (
      visual.shape.radiusMeters
        ? [visual.shape.radiusMeters * 2, visual.shape.radiusMeters * 2, visual.shape.radiusMeters * 2]
        : [1, 1, 1]
    );
    if (Math.max(...size) > 14 && entities.length > 2) continue;
    points.push({ position, halfSize: [size[0] / 2, size[1] / 2, size[2] / 2] });
  }

  for (const assembly of readArticulatedAssemblyMetadata(runtime.document.metadata?.articulatedAssemblies)) {
    const anchor = runtime.document.entities[assembly.anchorEntityId]?.transform?.position;
    if (!anchor) continue;
    const sweepRadius = assembly.linkLengthMeters * assembly.linkEntityIds.length + 0.5;
    points.push({ position: anchor, halfSize: [sweepRadius, sweepRadius, 0.5] });
  }

  if (points.length === 0) return { position: [5, 5, 10], target: [0, 2, 0] };

  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], point.position[axis] - point.halfSize[axis]);
      max[axis] = Math.max(max[axis], point.position[axis] + point.halfSize[axis]);
    }
  }

  const target: [number, number, number] = [
    (min[0] + max[0]) / 2,
    (min[1] + max[1]) / 2,
    (min[2] + max[2]) / 2
  ];
  const width = Math.max(6, max[0] - min[0]);
  const height = Math.max(5, max[1] - min[1]);
  const depth = Math.max(1, max[2] - min[2]);
  const tanHalfFov = Math.tan((45 * Math.PI / 180) / 2);
  const distance = Math.max(height / (2 * tanHalfFov), width / (2 * (16 / 9) * tanHalfFov)) * 1.18 + depth / 2;

  return {
    position: [target[0], target[1], target[2] + distance],
    target
  };
}


function App() {
  const experienceMode = useAppStore(state => state.experienceMode);
  const [runtime, setRuntime] = useState<WorldRuntime | null>(null);
  const runtimeRef = useRef<WorldRuntime | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'sandbox' | 'showcase'>('sandbox');

  useEffect(() => {
    async function init() {
      // Use the atomic loading pipeline with default Angry Birds lab
      const result = await replaceWorld(angryBirdsWorldDoc as any);
      
      if (result.success && result.runtime) {
        runtimeRef.current = result.runtime;
        setRuntime(result.runtime);
        result.runtime.start();
        useAppStore.getState().setIsPlaying(true);
        useAppStore.getState().setInteractionMode('interact');
      } else {
        setError(result.errors?.join('\n') || 'Unknown error during world load');
      }
    }
    
    init();
    
    return () => {
      if (runtimeRef.current) {
        runtimeRef.current.stop();
        if (runtimeRef.current.physics) {
          runtimeRef.current.physics.dispose();
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!runtime) return;
    
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      runtime.setKeyDown(e.key);
    };
    
    const onKeyUp = (e: KeyboardEvent) => {
      runtime.setKeyUp(e.key);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [runtime]);

  const handleWorldReplace = (newRuntime: WorldRuntime) => {
    const previousRuntime = runtimeRef.current;
    if (previousRuntime && previousRuntime !== newRuntime) {
      previousRuntime.stop();
      if (previousRuntime.physics) {
        previousRuntime.physics.dispose();
      }
    }
    runtimeRef.current = newRuntime;
    setRuntime(newRuntime);
    newRuntime.start();
    const appStore = useAppStore.getState();
    appStore.setExperienceMode('learn');
    appStore.setSelectedEntityId(null);
    appStore.setHoveredEntityId(null);
    appStore.clearActivePointerInteraction();
    appStore.setIsTransforming(false);
    appStore.setIsDraggingEntity(false);
    appStore.setIsDraggingAngleHandle(false);
    appStore.setIsPlaying(true);
    appStore.setInteractionMode('interact');
    appStore.setSceneGraphOpen(false);
    appStore.setEditTransformPreview(null);
    appStore.setIsCameraAtInteractionView(true);
    appStore.requestCameraHome();
    appStore.setShowVectors(newRuntime.document.metadata?.experimentStrategy !== 'perturbation_comparison');
  };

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
    <div data-worldmatica-viewport style={{ width: '100vw', height: '100vh', background: '#111', position: 'relative' }}>
      
      {/* Sandbox View */}
      <div style={{ display: view === 'sandbox' ? 'block' : 'none', width: '100%', height: '100%' }}>
        <SandboxCanvas runtime={runtime} />
        
        <AppErrorBoundary>
          <NotebookUI runtime={runtime} onWorldReplace={handleWorldReplace} onViewShowcase={() => setView('showcase')} />
          {experienceMode === 'studio' && <MasteryLoop runtime={runtime} onWorldReplace={handleWorldReplace} />}
        </AppErrorBoundary>
      </div>

      {/* Showcase View */}
      {view === 'showcase' && (

        <ShowcaseUI 
          onClose={() => setView('sandbox')} 
          onLoadWorld={async (world: ValidatedWorldDocument) => {
            const res = await replaceWorld(world);
            if (res.success && res.runtime) {
              handleWorldReplace(res.runtime);
              setView('sandbox');
            } else {
              alert("Failed to load world from showcase.");
            }
          }} 
        />
      )}
    </div>
  );
}

export default App;
