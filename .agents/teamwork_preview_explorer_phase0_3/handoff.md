# Phase 0 Exploration Report: UI, Presentation Layer, Services & Requirements R1-R4 Status

**Agent:** Explorer 3  
**Target Directory:** `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d`  
**Date:** August 1, 2026  

---

## 1. Observation

### A. Directory & UI Component Hierarchy
- **`src/components/` Directory:** Does NOT exist. No files exist under `src/components/`.
- **`src/App.tsx` (lines 51–58):**
  ```tsx
  <div style={{ width: '100vw', height: '100vh', background: '#111' }}>
    <Canvas camera={{ position: [5, 5, 10], fov: 45 }}>
      <color attach="background" args={['#1a1a1a']} />
      <OrbitControls makeDefault />
      <WorldRenderer runtime={runtime} />
    </Canvas>
    <NotebookUI runtime={runtime} />
  </div>
  ```
  Observation: `<OrbitControls makeDefault />` is statically rendered. There is no camera controller switching, Mode Switcher, or input mapper listener setup in `App.tsx`.
- **`src/ui/NotebookUI.tsx` (lines 118–154, 357–469):**
  Observation: Top bar contains world title, Undo (`undo`), Redo (`redo`), Play/Pause (`togglePlay`), and Reset (`handleReset`). Side panel toggles cover `Modules`, `Diagnostics`, `Contributions`, `Observables`, and `AI Creator`.
  Observation: Prompt input is currently an inline text box (`lines 419–435`) within the `AI Creator` side panel tab (`activePanel === 'ai'`). No separate `AIPromptBar.tsx` exists.
- **Empty Subdirectories in `src/ui/`:**
  `src/ui/GraphPanel`, `src/ui/ModuleInspector`, `src/ui/NotebookUI`, `src/ui/ObservableInspector` exist as empty directories with zero files inside.
- **Zustand App Store (`src/ui/store.ts`, lines 3–18):**
  ```ts
  interface AppState {
    selectedEntityId: string | null;
    setSelectedEntityId: (id: string | null) => void;
    activePanel: 'none' | 'observables' | 'modules' | 'tree' | 'ai' | 'diagnostics';
    setActivePanel: (panel: ...) => void;
    isPlaying: boolean;
    setIsPlaying: (playing: boolean) => void;
    creatorMode: boolean;
    setCreatorMode: (mode: boolean) => void;
    activeBrush: { friction: number; color: string; label: string } | null;
    setActiveBrush: (brush: ...) => void;
  }
  ```
  Observation: Store does not contain `mode: 'analyze' | 'play'`, vector overlay options, or entity inspection state.

### B. Three.js / React Three Fiber Presentation Layer (`src/adapters/rendering/WorldRenderer.tsx`)
- **Entity Rendering (`SemanticEntityView`, lines 114–130, 265–314):**
  Observation: Transforms are pulled directly from `runtime.physics.getTransform(entity.id)` during `useFrame`. Handles `visual.mesh` geometry rendering, pointer-based surface friction painting, and pitch drag rotation.
- **Exhaustiveness Guard (`SemanticEntityView`, lines 212–226):**
  ```ts
  switch (cap.type) {
    case "physics.rigidBody":
    case "physics.collider":
    case "hasSurface":
    case "hasVelocity":
    case "hasPosition":
    case "supportsCollision":
    case "movable":
    case "hasMass":
    case "paintableFriction":
      break;
    default:
      assertNever(cap);
  }
  ```
  Observation: `assertNever` will throw runtime errors if new capability types (e.g. `physics.thruster`, `physics.spring`, `input.controllable`) are added without updating the switch statement.
- **Vector Overlays (`VelocityArrow3D`, lines 64–98):**
  Observation: `VelocityArrow3D` is rendered inside `WorldRenderer.tsx` for modules with presentation type `3d-vector-arrow`. It updates a single red (`0xff0000`) `ArrowHelper` based on velocity observables.
  Observation: No standalone `VectorOverlayRenderer.tsx` component exists. Force vectors (gravity, friction, thruster, spring), tension vectors, dynamic scaling, color-coding, and UI visibility controls are missing.

### C. Services & AI Integration (`src/core/ai/GeminiService.ts`)
- **Service Location:** `GeminiService.ts` is located in `src/core/ai/GeminiService.ts`. No `src/services/` folder exists.
- **Gemini API Integration (`lines 74–97, 108–129`):**
  Observation: Calls `gemini-1.5-flash` API endpoint via REST fetch with structured system prompt. Parses returned markdown `json` blocks and validates against `WorldCommandSchema.safeParse`.
- **Fallback Intent Parser (`lines 143–222`):**
  Observation: Regex/keyword matcher maps natural language inputs to `module.install` or `module.uninstall` commands for preset modules (`interaction.frictionPainting`, `lens.velocityVector`, `physics.energy.kinetic`, `physics.energy.potential`, `lens.challenge`).
- **Command Scope & Compliance:**
  Observation: Commands are limited to module install/uninstall. Gemini service does not currently generate full `world.create` schemas, entity creations/updates, or thruster/spring/input capabilities. Prompt outputs strictly adhere to Zod declarative schemas with zero code injection (`eval` / raw JS).

### D. Physics Runtime & Self-Healing Safeguards (`src/core/runtime/WorldRuntime.ts`)
- **Physics Step Loop (`lines 436–454`):**
  ```ts
  public step(deltaSeconds: number) {
    if (this.physics) {
      this.physics.step(deltaSeconds);
      const transform = this.physics.getTransform("skateboard-1");
      if (transform) {
        try { this.observables.set("skateboard-1.position", transform.position, "physics"); } catch(e) {}
      }
      ...
    }
  }
  ```
  Observation: `step()` calls `this.physics.step(deltaSeconds)` without checking position or velocity values for `NaN`, `Infinity`, `null`, or `undefined`. There is no 1-frame rollback snapshot mechanism in `WorldRuntime.ts`. Entity ID `"skateboard-1"` is hardcoded.

### E. Canonical Zod Schemas (`src/core/document/schema.ts`)
- **Capability Union (`lines 94–100`):**
  Observation: `CapabilitySchema` is a discriminated union of `VisualMeshCapabilitySchema`, `RigidBodyCapabilitySchema`, `ColliderCapabilitySchema`, `SurfaceMapCapabilitySchema`, and `FlagCapabilitySchema`.
  Observation: `physics.thruster`, `physics.spring`, `input.controllable`, and `regime` metadata are missing from Zod schemas.

---

## 2. Logic Chain

1. **R1 (Runtime LLM Generation):**
   - *Observation:* `GeminiService.ts` has functional Gemini API calling and offline fallback parsing, but `AIPromptBar.tsx` does not exist as a component. Inline text input is embedded in `NotebookUI.tsx`. `GeminiService` only outputs `module.install` / `module.uninstall`.
   - *Reasoning:* To satisfy R1, `AIPromptBar.tsx` must be created as a top-level prompt input bar, and `GeminiService.ts` must be extended to support prompt-to-world generation (generating full Zod-compliant JSON documents and entity/capability commands without code injection).

2. **R2 (Self-Healing Safeguards & 3D Force Vectors):**
   - *Observation:* `WorldRuntime.ts` `step()` directly steps physics without numerical validation. `WorldRenderer.tsx` contains an internal `VelocityArrow3D` helper for velocity only.
   - *Reasoning:* To satisfy R2, `WorldRuntime.ts` needs a pre-step state snapshot and post-step `NaN`/`Infinity` checker that triggers a 1-frame rollback on illegal values. `VectorOverlayRenderer.tsx` must be created as a dedicated presentation component to render Force (gravity, friction, thrusters, springs), Tension, and Velocity vectors with color coding and UI toggles.

3. **R3 (Universal Capabilities, Multi-Regime Schema & Entity Inspector):**
   - *Observation:* `CapabilitySchema` in `schema.ts` lacks thruster and spring definitions. `RapierPhysicsAdapter.ts` lacks thruster force application and Hooke's Law spring solvers. `EntityInspector.tsx` does not exist.
   - *Reasoning:* To satisfy R3, Zod schemas for `physics.thruster` and `physics.spring` must be added to `schema.ts`, solvers integrated into Rapier adapter, `regime` metadata included in world documents, and `EntityInspector.tsx` built to inspect/edit entity capability properties in real-time via Zod transactions.

4. **R4 (Generalized Input Mapper & Dual-Mode Playback):**
   - *Observation:* `schema.ts` has no `input.controllable` schema. No `InputControllerAdapter.ts` exists. `App.tsx` has fixed `<OrbitControls>`. Top bar has no Mode Switcher button.
   - *Reasoning:* To satisfy R4, `input.controllable` schema and `InputControllerAdapter.ts` must map WASD/gamepad events to physics thrusters/impulses. A Mode Switcher ("Analyze Lab" vs "Play Game") must be added to the top bar, and a smooth R3F Chase Camera activated in Play Game mode.

---

## 3. Caveats

- **External Gemini API Key:** `GeminiService.ts` requires `VITE_GEMINI_API_KEY` for live LLM calls. If absent, it relies on `parseIntentFallback`. Fallback MUST be updated alongside API prompt templates for any new capabilities.
- **Empty UI Folders:** The empty subdirectories in `src/ui/` (`GraphPanel`, `ModuleInspector`, `NotebookUI`, `ObservableInspector`) indicate incomplete or refactored UI structure. Clean modular components should be placed in `src/components/` or structured inside `src/ui/`.
- **Rapier Physics Exhaustiveness:** `RapierPhysicsAdapter.ts` and `WorldRenderer.tsx` both use `assertNever` exhaustiveness checks on capability types. Adding any new capability to `schema.ts` without updating both files will cause runtime crashes during document reconciliation or rendering.

---

## 4. Conclusion

The codebase possesses a solid architectural foundation: atomic document pipeline, Zod schema validation, transaction sourcing in `WorldRuntime.ts`, and initial R3F presentation projections. However, key components and capability schemas for Requirements R1–R4 are currently missing:

| Requirement | Current Status | Missing Implementation Parts |
| :--- | :--- | :--- |
| **R1: Runtime LLM Generation** | **Partial** | Missing `AIPromptBar.tsx` component; `GeminiService.ts` needs full world state generation capabilities. |
| **R2: Self-Healing & 3D Vectors** | **Partial** | Missing NaN/Infinity 1-frame rollback guard in `WorldRuntime.ts`; missing `VectorOverlayRenderer.tsx` for force/tension vectors. |
| **R3: Universal Capabilities & Inspector** | **Partial** | Missing `physics.thruster`, `physics.spring`, `regime` Zod schemas; missing physics solvers; missing `EntityInspector.tsx`. |
| **R4: Input Mapper & Dual-Mode** | **Missing** | Missing `input.controllable` schema; missing `InputControllerAdapter.ts`; missing top-bar Mode Switcher; missing Chase Camera. |

---

## 5. Verification Method

To verify these findings independently:

1. **Check Directory & File Existence:**
   ```bash
   # Confirm missing src/components directory and specific missing files
   ls -la src/components/
   ls -la src/ui/AIPromptBar.tsx src/ui/EntityInspector.tsx src/adapters/rendering/VectorOverlayRenderer.tsx src/adapters/input/InputControllerAdapter.tsx
   ```
2. **Run Unit Tests:**
   ```bash
   npm test
   ```
   *Expected:* 12/12 passing unit tests in `src/tests/`, `src/core/document/pipeline.test.ts`, `src/core/runtime/WorldRuntime.test.ts`.
3. **Run Production Build:**
   ```bash
   npm run build
   ```
   *Expected:* Clean compilation without TypeScript errors.
4. **Code Inspection:**
   - Inspect `src/core/document/schema.ts` for missing `physics.thruster`, `physics.spring`, `input.controllable`.
   - Inspect `src/core/runtime/WorldRuntime.ts` line 436 `step()` for lack of NaN/Inf checks and 1-frame state snapshot rollback.
   - Inspect `src/adapters/rendering/WorldRenderer.tsx` line 64 for hardcoded `VelocityArrow3D` and missing force/tension vector renderers.
