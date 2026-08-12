# Milestone 2 (R2 3D Force Vectors Overlay) Exploration Report

**Agent:** Explorer 2  
**Working Directory:** `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/explorer_m2_2`  
**Date:** 2026-08-01  

---

## 1. Observation

### Codebase & Component Inspection
1. **`src/components/VectorOverlayRenderer.tsx`:** Does not currently exist.
2. **`src/adapters/rendering/WorldRenderer.tsx` (lines 64–98):**
   - Contains a prototype `VelocityArrow3D` component that renders a single red (`0xff0000`) `<arrowHelper>` for `lens.velocityVector` module based on an observable string like `"{targetId}.velocity"`.
   - Uses linear scaling (`length * 0.2`) without length clamping, min/max bounds, or dynamic head scaling.
   - Does not support force vector types (thrusters, springs, gravity, tension) or color coding.
3. **`src/core/document/schema.ts` (lines 3–34, 42–100):**
   - Explicitly defines `Vector3Schema` (3-tuple of finite numbers), `QuaternionSchema` (4-tuple of finite numbers with non-zero magnitude check), `TransformSchema`, and capability union `CapabilitySchema` (`visual.mesh`, `physics.rigidBody`, `physics.collider`, `surface.frictionMap`, `FlagCapabilitySchema`).
   - Does not yet define explicit `physics.thruster` or `physics.spring` Zod schemas (scheduled for M3), though entity capabilities and module presentations need to be fully accommodated by the 3D vector overlay architecture.
4. **`src/adapters/physics/RapierPhysicsAdapter.ts` (lines 153–172):**
   - Provides `getTransform(entityId)` returning `{ position: [x, y, z], rotation: [x, y, z, w] }` (Quaternion).
   - Provides `getVelocity(entityId)` returning `[vx, vy, vz]`.
   - Synchronizes gravity acceleration via `this.world.gravity` from `core.gravity` installed module (`[0, -9.81, 0]`).
5. **`src/modules/velocity-vector/VelocityVectorLens.ts` (lines 11–17):**
   - Defines presentation `{ id: "velocity-arrow-3d", type: "3d-vector-arrow", sourceObservable: "{targetId}.velocity" }`.
6. **`src/ui/store.ts` (lines 3–36):**
   - Current Zustand app store tracks `selectedEntityId`, `activePanel`, `isPlaying`, `creatorMode`, and `activeBrush`.
   - Currently lacks vector overlay visibility toggles (e.g. `showVelocityVectors`, `showForceVectors`, `showLabels`).
7. **Test Suite Status (`npm test`):**
   - Output: 8 test files passed, 72 unit tests passed (including `pipeline.test.ts`, `WorldRuntime.test.ts`, `CommandBoundaryCompliance.test.ts`, `GeminiService.test.ts`, `AIPromptBar.test.tsx`, `M1_AdversarialStressTest.test.tsx`).

---

## 2. Logic Chain

### A. Physics Vector Derivation & Vector Overlay Architecture
To present mathematically accurate 3D vector overlays, vectors must be dynamically calculated from entity state, rigid body transforms, and capability parameters:

1. **Velocity Vectors ($\vec{v}$):**
   - **Origin:** Center of mass position $\vec{p}_{\text{world}} = (x, y, z)$ from `runtime.physics.getTransform(entityId)`.
   - **Direction & Magnitude:** Linear velocity vector $\vec{v} = (v_x, v_y, v_z)$ from `runtime.physics.getVelocity(entityId)` or `{entityId}.velocity` observable graph. Magnitude $v = \|\vec{v}\|$.
   - **Color Standard:** Cyan / Electric Blue (`#00f0ff` / `0x00f0ff`).

2. **Applied Force Vectors (Thrusters / Actuators $\vec{F}_{\text{thrust}}$):**
   - **Origin:** Thruster attachment point $\vec{p}_{\text{thrust}} = \vec{p}_{\text{entity}} + \mathbf{R} \cdot \vec{r}_{\text{local}}$, where $\mathbf{R}$ is the entity's normalized world orientation quaternion and $\vec{r}_{\text{local}}$ is the local offset.
   - **Direction:** World-space thrust vector $\vec{d}_{\text{world}} = \mathbf{R} \cdot \vec{d}_{\text{local}}$.
   - **Magnitude:** Thruster force magnitude $F_{\text{thrust}}$ in Newtons (N).
   - **Color Standard:** Orange / Red (`#ff4500` / `0xff4500`).

3. **Spring Force Vectors (Hooke's Law $\vec{F}_{\text{spring}}$):**
   - **Origin:** Attachment point $\vec{x}_A = \vec{p}_A + \mathbf{R}_A \cdot \vec{r}_{A, \text{local}}$ on Body A.
   - **Direction & Magnitude:** Displacement vector $\vec{D} = \vec{x}_B - \vec{x}_A$ towards Body B. Distance $L = \|\vec{D}\|$. Force vector $\vec{F}_{\text{spring}} = -k (L - L_0) \cdot \frac{\vec{D}}{L}$.
   - **Color Standard:** Bright Lime / Green (`#32cd32` / `0x32cd32`).

4. **Tension Force Vectors ($\vec{F}_{\text{tension}}$):**
   - **Origin:** Cable/rod attachment point on entity.
   - **Direction & Magnitude:** Vector directed along cable towards constraint anchor point $\vec{F}_{\text{tension}} = T \cdot \hat{u}_{\text{cable}}$.
   - **Color Standard:** Magenta / Purple (`#ff00ff` / `0xff00ff`).

5. **Gravity Force Vectors ($\vec{F}_{\text{gravity}}$):**
   - **Origin:** Entity center of mass $\vec{p}_{\text{world}}$.
   - **Direction & Magnitude:** $\vec{F}_{\text{gravity}} = m \cdot \vec{g}$ using body mass $m$ and world gravity acceleration $\vec{g}$.
   - **Color Standard:** Gold / Amber (`#ffd700` / `0xffd700`).

---

### B. Dynamic Scaling & Clamping Math Model
Direct linear mapping ($L = c \cdot \|\vec{F}\|$) breaks visual presentation when force values span orders of magnitude (e.g. 0.01 N to 1000 N). 

**Recommended Scaling Algorithm:**
$$\text{displayLength}(x) = \text{clamp}\left( L_{\text{min}} + s \cdot \ln(1 + k \cdot x), L_{\text{min}}, L_{\text{max}} \right)$$
- $L_{\text{min}} = 0.4$ meters (ensures small non-zero vectors remain legible).
- $L_{\text{max}} = 3.5$ meters (prevents large vectors from exceeding scene bounds).
- Visibility Threshold $\epsilon = 1e-4$ (hides arrow when magnitude is negligible).
- **Proportional Head & Shaft Scaling:**
  - Cone head length: $h_{\text{len}} = \text{clamp}(0.25 \cdot \text{displayLength}(x), 0.15, 0.45)$ meters.
  - Cone head radius: $h_{\text{rad}} = \text{clamp}(0.10 \cdot \text{displayLength}(x), 0.08, 0.25)$ meters.
  - Cylinder shaft radius: $r_{\text{shaft}} = \text{clamp}(0.03 \cdot \text{displayLength}(x), 0.02, 0.08)$ meters.

---

### C. Strict Compliance with AGENTS.md Invariant 7
**AGENTS.md Invariant 7 Requirement:**
> "Ambiguous rotations, units, shapes, and transforms are forbidden. All accepted authoring rotations must be normalized to Quaternions before the document enters the runtime."

**Implementation Standards for `VectorOverlayRenderer.tsx`:**
1. **Explicit Data Interfaces:**
   ```ts
   export interface VectorDescriptor3D {
     id: string;
     entityId: string;
     category: 'velocity' | 'applied_force' | 'spring_force' | 'tension_force' | 'gravity_force';
     origin: THREE.Vector3;
     direction: THREE.Vector3; // Normalized unit vector
     rawMagnitude: number;
     displayLength: number;
     unit: 'm/s' | 'N';
     color: string;
     label?: string;
   }
   ```
2. **Quaternion Transformations:**
   - Raw physics transforms `[x, y, z, w]` are converted directly into `THREE.Quaternion` and normalized (`quat.normalize()`).
   - Local attachment offsets are transformed via `.applyQuaternion(quat)` before adding to position vectors.
3. **No Unlabelled Array Inferences:**
   - Arrays are converted immediately into typed `THREE.Vector3` or `THREE.Quaternion` at boundary.

---

## 3. Caveats

1. **Schema Evolution (M2 vs M3):**
   - `physics.thruster` and `physics.spring` canonical Zod schemas are formally added in M3. `VectorOverlayRenderer.tsx` must be designed with generic capability matchers so that as M3 schemas land, no refactor of the vector renderer is needed.
2. **Observable vs Direct Physics Query:**
   - High-rate vector animation during simulation (`useFrame`) should query `runtime.physics` directly for real-time positions/velocities/forces to avoid unnecessary React state re-renders, while reading static parameters (mass, spring constant $k$) from document capabilities.
3. **Performance with Many Entities:**
   - Instanced mesh rendering or reusable `THREE.Mesh` objects (cylinder shaft + cone tip) should be used instead of recreating geometries every frame to prevent garbage collection spikes.

---

## 4. Conclusion

`VectorOverlayRenderer.tsx` should be implemented as a dedicated React Three Fiber component in `src/components/VectorOverlayRenderer.tsx` and included inside `<Canvas>` within `WorldRenderer.tsx`.

### Key Design Pillars:
1. **Multi-Vector Classification & Color Coding:**
   - Velocity: `#00f0ff` (Cyan)
   - Thruster / Applied Force: `#ff4500` (Orange-Red)
   - Spring Force: `#32cd32` (Lime-Green)
   - Tension Force: `#ff00ff` (Magenta)
   - Gravity: `#ffd700` (Gold)
2. **Logarithmic/Sqrt Clamped 3D Mesh Rendering:**
   - Solid 3D arrow geometry (cylinder shaft + cone tip) with dynamic $L_{\text{min}} = 0.4\text{m}$, $L_{\text{max}} = 3.5\text{m}$, proportional head scaling, and optional floating HTML/Text magnitude labels.
3. **Strict Quaternion Math Invariants:**
   - All spatial transformations use `THREE.Vector3` and normalized `THREE.Quaternion` strictly following AGENTS.md invariant 7.

---

## 5. Verification Method

To verify these findings and the future implementation:

1. **Unit Test Verification:**
   Run Vitest test suite to verify existing component and runtime tests pass:
   ```bash
   npm test
   ```
   *Expected:* All 72 tests in 8 test files pass.
2. **Code Inspection:**
   - Confirm `src/components/VectorOverlayRenderer.tsx` adheres to strict `THREE.Quaternion` normalization and typed `VectorDescriptor3D` interfaces.
   - Inspect `WorldRenderer.tsx` integration to verify fallback compatibility with `installedModules` presentations.
3. **Browser Visual Verification:**
   - Launch app via `npm run dev`.
   - Install `lens.velocityVector` module and observe cyan velocity vector arrow updating dynamically on moving bodies.
