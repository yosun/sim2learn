# Original User Request

## Initial Request — 2026-08-01T14:56:50Z

Build the **Learn Magically Multi-Regime Physics & STEAM Game Engine** in `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d`. The platform must be resilient ("just always works"), visually intuitive ("see the invisible vectors"), and support pluggable **Physical Regimes** (Macroscopic Mechanics, Electromagnetism, Chemistry/Molecular Dynamics, Quantum Mechanics, Relativity). 

Critically, **the engine must support Runtime LLM Generation** (powered by Gemini 3.1 Pro or 3.6 Flash), allowing users to type natural language prompts to dynamically generate and modify playable STEAM games and interactive labs using strict declarative data.

Working directory: `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d`
Integrity mode: development

## Requirements

### R1. Runtime LLM Generation (Gemini Integration)
Implement `AIPromptBar.tsx` and integrate it with `GeminiService.ts` to allow users to generate entire interactive 3D worlds from natural language. Ensure Gemini outputs strict Zod-compliant JSON documents representing the world state, adhering to the "no code generation/injection" compliance rules.

### R2. Self-Healing Engine Safeguards & 3D Force Vectors
Implement self-healing physics guards in `WorldRuntime.ts` to detect NaN/infinity coordinates and perform 1-frame rollbacks cleanly. Implement dynamic 3D Force, Velocity, and Tension vector arrows in `VectorOverlayRenderer.tsx` anchored to entities.

### R3. Universal Capabilities, Multi-Regime Schema & Entity Inspector
Implement canonical Zod schemas and physics solvers for `physics.thruster` (linear/angular forces), `physics.spring` (Hooke's Law F = -kx), and `regime` document schema declaration (`macroscopic.mechanics`, `electromagnetism`, etc.). Implement `EntityInspector.tsx` enabling users to edit physical properties via Zod transactions.

### R4. Generalized Input Mapper & Dual-Mode Playback
Implement `input.controllable` schema and `InputControllerAdapter.ts` mapping keyboard/gamepad inputs to thruster forces/impulses on *any* object. Add a top-bar Mode Switcher ("🔍 Analyze Lab Mode" vs "🎮 Play Game Mode").

## Acceptance Criteria

### Automated Tests & Quality
- [ ] `npm run test` (`vitest`) passes with 100% test success across all multi-regime capability schemas and runtime tests.
- [ ] `npm run build` (`tsc -b && vite build`) completes with zero TypeScript or bundling errors.

### Visual & Interactive Playability
- [ ] Users can type a prompt in the AI Bar and see a Zod-compliant world instantly render without errors.
- [ ] Switching to "🎮 Play Game Mode" enables controlling entities using WASD/Keyboard inputs with smooth 3D chase camera tracking.
