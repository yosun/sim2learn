# Handoff Report — Milestone 2 (R2): 3D Force Vectors & VectorOverlayRenderer Design

## 1. Observation

### Codebase Analysis & Exact References
1. **Existing Vector Rendering (`src/adapters/rendering/WorldRenderer.tsx`)**:
   - Lines 44–62: `ModulePresentations` loops through installed modules and checks for `p.type === '3d-vector-arrow'`.
   - Lines 64–98: `VelocityArrow3D` component uses `THREE.ArrowHelper` directly:
     ```tsx
     // WorldRenderer.tsx:86-87
     arrowRef.current.setDirection(dir);
     arrowRef.current.setLength(length * 0.2); 
     ```
   - *Limitations observed*: Hardcoded color (`0xff0000`), hardcoded scale multiplier (`0.2`), single vector type (velocity only), no minimum/maximum length clamping, no UI state integration, no label rendering, and basic `THREE.ArrowHelper` geometry without custom head/shaft thickness control.

2. **Application State (`src/ui/store.ts`)**:
   - Lines 3–18: `AppState` currently contains `selectedEntityId`, `activePanel`, `isPlaying`, `creatorMode`, and `activeBrush`.
   - *Limitation observed*: Lacks state fields for vector overlay visibility toggles (`showForces`, `showVelocity`, `showTension`) and scalar multiplier (`vectorScale`).

3. **User Interface (`src/ui/NotebookUI.tsx`)**:
   - Lines 121–157: Top toolbar and side panel toggles.
   - *Limitation observed*: Lacks controls or sliders for toggling 3D force vectors or adjusting visual vector scale in real-time.

4. **Observable Graph (`src/core/observables/schema.ts` & `src/core/runtime/WorldRuntime.ts`)**:
   - Lines 5–14 (`schema.ts`): `ObservableDefinition` defines `valueType: "vector3"` and `dimension: "velocity" | "acceleration" | "energy"`.
   - Lines 447–453 (`WorldRuntime.ts`): `skateboard-1.velocity` updated every step from physics adapter linear velocity `[vx, vy, vz]`.

---

## 2. Logic Chain

1. **Observation**: Current 3D vector presentation in `WorldRenderer.tsx:64-98` is a single-purpose velocity helper using hardcoded parameters (`0xff0000` red, `0.2` scale factor).
2. **Deduction**: Milestone 2 R2 requires multi-category 3D vector overlays (Velocity, Gravity Force, Normal Force, Friction Force, Thrust/Applied Force, Tension/Spring Force, Net Force) with distinct color coding, dynamic magnitude scaling with min/max caps, and interactive UI toggles.
3. **Architectural Standard**: According to `AGENTS.md`:
   - The Semantic World Document is the durable source of truth.
   - R3F components are strictly non-authoritative presentation layers.
   - Vector overlays must consume observable state reactively without mutating physics or document state.
4. **Design Requirements Synthesis**:
   - **Component Location**: `src/adapters/rendering/VectorOverlayRenderer.tsx`.
   - **Color Coding Standard**:
     - 🟦 **Velocity ($\vec{v}$)**: `#0088ff` (Bright Cyan/Blue)
     - 🟡 **Friction Force ($\vec{F}_f$)**: `#f59e0b` (Amber / Yellow)
     - 🟢 **Thrust / Applied Force ($\vec{F}_a$)**: `#22c55e` (Emerald Green)
     - 🩵 **Tension / Spring Force ($\vec{F}_t$)**: `#06b6d4` (Cyan)
     - 🟠 **Gravity Force ($\vec{F}_g$)**: `#f97316` (Orange)
     - ⚪ **Normal Force ($\vec{F}_n$)**: `#f8fafc` (White / Light Slate)
     - 🟣 **Net Force ($\vec{F}_{net}$)**: `#d946ef` (Magenta / Purple)
   - **Scaling & Clamping Math**:
     - Raw vector magnitude: $M = \|\vec{V}\| = \sqrt{v_x^2 + v_y^2 + v_z^2}$
     - Minimum visibility threshold: $M_{thresh} = 0.01$ (hide arrow if $M < M_{thresh}$)
     - Rendered length equation: $L_{raw} = M \times k_{cat} \times S_{ui}$
     - Clamped rendered length: $L_{clamped} = \text{clamp}(L_{raw}, L_{min}, L_{max})$
       - Category factors: $k_{vel} = 0.35$, $k_{force} = 0.05$, $k_{tension} = 0.1$
       - World space limits: $L_{min} = 0.4\text{ m}$, $L_{max} = 5.0\text{ m}$
   - **Store Integration (`useAppStore`)**:
     - `showForces: boolean` (default `true`)
     - `showVelocity: boolean` (default `true`)
     - `showTension: boolean` (default `true`)
     - `vectorScale: number` (range `0.1` to `3.0`, default `1.0`)
     - `showVectorLabels: boolean` (default `true`)
   - **UI Component (`NotebookUI.tsx`)**:
     - Add a floating "Vector Overlay Controls" widget providing toggles and scale slider.

---

## 3. Caveats

- **Overlapping Vectors at Entity Origin**: Multiple vectors anchored to the same rigid body center (e.g. Gravity, Normal Force, Friction, Net Force) will collide visually if drawn from exact origin $(0,0,0)$.
  - *Recommendation*: Implement a slight visual origin offset along contact normals or radial offsets for force vector categories.
- **Physics Step vs Frame Rate**: Rapier steps at 60 Hz while R3F renders at monitor refresh rate. `useFrame` in R3F must read directly from `runtime.observables` or `runtime.physics` to prevent jitter.
- **Label Rendering Overhead**: 3D HTML labels (`@react-three/drei` `Html` or SVG projection) can impact performance if hundreds of vectors are drawn. Clamping maximum visible vectors and rendering labels conditionally via `showVectorLabels` toggle avoids performance bottlenecks.

---

## 4. Conclusion & Implementation Blueprint

### A. Store Extension (`src/ui/store.ts`)
Add vector control properties to `AppState` and default initializers:

```typescript
export interface AppState {
  // Existing state...
  
  // Vector Overlay Controls (Milestone 2 R2)
  showForces: boolean;
  setShowForces: (show: boolean) => void;
  
  showVelocity: boolean;
  setShowVelocity: (show: boolean) => void;

  showTension: boolean;
  setShowTension: (show: boolean) => void;

  vectorScale: number; // 0.1 to 3.0
  setVectorScale: (scale: number) => void;

  showVectorLabels: boolean;
  setShowVectorLabels: (show: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  // Existing initializers...
  
  showForces: true,
  setShowForces: (show) => set({ showForces: show }),
  
  showVelocity: true,
  setShowVelocity: (show) => set({ showVelocity: show }),

  showTension: true,
  setShowTension: (show) => set({ showTension: show }),

  vectorScale: 1.0,
  setVectorScale: (scale) => set({ vectorScale: scale }),

  showVectorLabels: true,
  setShowVectorLabels: (show) => set({ showVectorLabels: show }),
}));
```

---

### B. `VectorOverlayRenderer.tsx` Component Design (`src/adapters/rendering/VectorOverlayRenderer.tsx`)

```tsx
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAppStore } from '../../ui/store';
import { WorldRuntime } from '../../core/runtime/WorldRuntime';
import * as THREE from 'three';

export type VectorCategory = 'velocity' | 'force' | 'tension';

export type VectorType = 
  | 'velocity'
  | 'force.gravity'
  | 'force.normal'
  | 'force.friction'
  | 'force.thrust'
  | 'force.tension'
  | 'force.net';

export interface VectorColorConfig {
  color: string;
  categoryFactor: number; // k_cat
}

export const VECTOR_COLOR_MAP: Record<VectorType, VectorColorConfig> = {
  'velocity':       { color: '#0088ff', categoryFactor: 0.35 },
  'force.friction': { color: '#f59e0b', categoryFactor: 0.05 },
  'force.thrust':   { color: '#22c55e', categoryFactor: 0.05 },
  'force.tension':  { color: '#06b6d4', categoryFactor: 0.08 },
  'force.gravity':  { color: '#f97316', categoryFactor: 0.05 },
  'force.normal':   { color: '#f8fafc', categoryFactor: 0.05 },
  'force.net':      { color: '#d946ef', categoryFactor: 0.06 },
};

interface VectorArrowProps {
  entityId: string;
  vectorType: VectorType;
  observableId: string;
  runtime: WorldRuntime;
  label?: string;
  unit?: string;
  originOffset?: [number, number, number];
}

export function VectorArrowMesh({
  entityId,
  vectorType,
  observableId,
  runtime,
  label,
  unit = '',
  originOffset = [0, 0, 0]
}: VectorArrowProps) {
  const groupRef = useRef<THREE.Group>(null);
  const shaftRef = useRef<THREE.Mesh>(null);
  const headRef = useRef<THREE.Mesh>(null);

  const { showForces, showVelocity, showTension, vectorScale } = useAppStore();
  const config = VECTOR_COLOR_MAP[vectorType] || { color: '#ffffff', categoryFactor: 0.1 };

  // Category Visibility Filter
  const isCategoryVisible = () => {
    if (vectorType === 'velocity') return showVelocity;
    if (vectorType.startsWith('force.')) {
      if (vectorType === 'force.tension') return showTension && showForces;
      return showForces;
    }
    return true;
  };

  useFrame(() => {
    if (!groupRef.current || !runtime.physics) return;

    if (!isCategoryVisible()) {
      groupRef.current.visible = false;
      return;
    }

    let vecVal: [number, number, number] | undefined;
    try {
      vecVal = runtime.observables.get(observableId) as [number, number, number];
    } catch (e) {}

    const transform = runtime.physics.getTransform(entityId);

    if (!vecVal || !transform) {
      groupRef.current.visible = false;
      return;
    }

    const rawVec = new THREE.Vector3(...vecVal);
    const mag = rawVec.length();

    // Minimum Threshold Check
    if (mag < 0.01) {
      groupRef.current.visible = false;
      return;
    }

    // Dynamic Scaling & Clamping
    const L_raw = mag * config.categoryFactor * vectorScale;
    const L_clamped = THREE.MathUtils.clamp(L_raw, 0.4, 5.0);

    // Orientation
    const dir = rawVec.clone().normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);

    // Anchor Position
    const anchor = new THREE.Vector3(
      transform.position[0] + originOffset[0],
      transform.position[1] + originOffset[1],
      transform.position[2] + originOffset[2]
    );

    groupRef.current.position.copy(anchor);
    groupRef.current.quaternion.copy(quat);

    // Geometry Scaling (Shaft + Cone Head)
    const headLength = Math.min(0.3, L_clamped * 0.25);
    const shaftLength = Math.max(0.1, L_clamped - headLength);
    const shaftRadius = 0.03 * Math.sqrt(vectorScale);
    const headRadius = 0.08 * Math.sqrt(vectorScale);

    if (shaftRef.current) {
      shaftRef.current.scale.set(shaftRadius, shaftLength, shaftRadius);
      shaftRef.current.position.set(0, shaftLength / 2, 0);
    }

    if (headRef.current) {
      headRef.current.scale.set(headRadius, headLength, headRadius);
      headRef.current.position.set(0, shaftLength + headLength / 2, 0);
    }

    groupRef.current.visible = true;
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* Arrow Shaft (Cylinder) */}
      <mesh ref={shaftRef}>
        <cylinderGeometry args={[1, 1, 1, 12]} />
        <meshStandardMaterial color={config.color} roughness={0.3} metalness={0.2} />
      </mesh>
      {/* Arrow Head (Cone) */}
      <mesh ref={headRef}>
        <coneGeometry args={[1, 1, 12]} />
        <meshStandardMaterial color={config.color} roughness={0.3} metalness={0.2} />
      </mesh>
    </group>
  );
}

export function VectorOverlayRenderer({ runtime }: { runtime: WorldRuntime }) {
  const installedModules = runtime.document.installedModules || [];
  
  // Discover vector presentations dynamically across installed modules
  const vectorPresentations: Array<{ entityId: string; type: VectorType; observable: string; label: string }> = [];

  for (const m of installedModules) {
    const def = (runtime as any).constructor.ModuleRegistry?.[m.moduleId];
    if (def?.presentations) {
      for (const p of def.presentations) {
        if (p.type === '3d-vector-arrow' || p.type === '3d-force-vector') {
          let obs = p.sourceObservable || '';
          for (const [k, v] of Object.entries(m.bindings)) {
            obs = obs.replace(`{${k}Id}`, String(v)).replace(`{${k}}`, String(v));
          }
          const entityId = obs.split('.')[0];
          const type: VectorType = p.type === '3d-vector-arrow' ? 'velocity' : (p.id as VectorType) || 'force.net';
          vectorPresentations.push({
            entityId,
            type,
            observable: obs,
            label: p.id
          });
        }
      }
    }
  }

  // Also include base velocity vector for all movable entities
  const entities = Object.values(runtime.document.entities);
  for (const entity of entities) {
    const hasVelCap = entity.capabilities.some(c => c.type === 'hasVelocity' || c.type === 'physics.rigidBody');
    if (hasVelCap) {
      const velObs = `${entity.id}.velocity`;
      if (!vectorPresentations.some(v => v.observable === velObs)) {
        vectorPresentations.push({
          entityId: entity.id,
          type: 'velocity',
          observable: velObs,
          label: `${entity.name} Velocity`
        });
      }
    }
  }

  return (
    <>
      {vectorPresentations.map((v, i) => (
        <VectorArrowMesh
          key={`${v.observable}-${i}`}
          entityId={v.entityId}
          vectorType={v.type}
          observableId={v.observable}
          runtime={runtime}
          label={v.label}
        />
      ))}
    </>
  );
}
```

---

### C. UI Overlay Controls (`src/ui/NotebookUI.tsx`)
Add a floating 3D Vector Controls Widget:

```tsx
function VectorControlsWidget() {
  const {
    showForces, setShowForces,
    showVelocity, setShowVelocity,
    showTension, setShowTension,
    vectorScale, setVectorScale,
    showVectorLabels, setShowVectorLabels
  } = useAppStore();

  return (
    <div style={{
      position: 'absolute',
      top: '70px',
      left: '20px',
      background: 'rgba(20, 20, 25, 0.9)',
      backdropFilter: 'blur(8px)',
      padding: '12px 16px',
      borderRadius: '8px',
      border: '1px solid rgba(255,255,255,0.15)',
      color: 'white',
      zIndex: 900,
      fontSize: '12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px'
    }}>
      <div style={{ fontWeight: 'bold', color: '#88ccff', borderBottom: '1px solid #444', paddingBottom: '4px' }}>
        🏹 3D Vector Overlay Controls
      </div>

      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input type="checkbox" checked={showVelocity} onChange={e => setShowVelocity(e.target.checked)} />
          <span style={{ color: '#0088ff' }}>🟦 Velocity ($\vec{v}$)</span>
        </label>
        
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input type="checkbox" checked={showForces} onChange={e => setShowForces(e.target.checked)} />
          <span style={{ color: '#22c55e' }}>🟢/🟡 Forces ($\vec{F}$)</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input type="checkbox" checked={showTension} onChange={e => setShowTension(e.target.checked)} />
          <span style={{ color: '#06b6d4' }}>🩵 Tension ($\vec{F}_t$)</span>
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
        <span>Scale ({vectorScale.toFixed(1)}x):</span>
        <input
          type="range"
          min="0.1"
          max="3.0"
          step="0.1"
          value={vectorScale}
          onChange={e => setVectorScale(parseFloat(e.target.value))}
          style={{ flex: 1, accentColor: '#6366f1' }}
        />
      </div>
    </div>
  );
}
```

---

## 5. Verification Method

1. **Automated Testing**:
   - Run unit/schema compliance tests:
     ```bash
     npm test
     ```
   - Verify zero regression in `CommandBoundaryCompliance.test.ts` and `WorldRuntime.test.ts`.

2. **Browser Verification (Playwright & Visual Audit)**:
   - Launch browser dev server:
     ```bash
     npm run dev
     ```
   - Execute Playwright integration check (`npx playwright test`).
   - Visually confirm in the running browser:
     - Velocity arrows render in Blue (`#0088ff`) when physics simulation is unpaused.
     - Toggling `showVelocity`, `showForces`, and `showTension` dynamically shows/hides vector arrows instantly.
     - Adjusting the `vectorScale` slider smoothly resizes shaft/head geometry between 0.1x and 3.0x without clipping or zero-division errors.
     - No browser console errors during start, play, pause, reset, or parameter changes.
