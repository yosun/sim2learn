# Project: Learn Magically Multi-Regime Physics & STEAM Game Engine

## Architecture
The platform is an AI-native educational physics & STEAM game engine built with React, Three.js / React Three Fiber, Rapier physics, and Zod schemas.
The Semantic World Document is the durable source of truth. All capabilities are declared via canonical Zod schemas (`z.infer`).
Presentation layers (R3F) and runtime simulation adapters (Rapier) are strictly non-authoritative projections of the world document state.

## Code Layout
- `src/schema/` or `src/core/`: Canonical Zod schemas for World Document, entities, capabilities (`physics.thruster`, `physics.spring`, `input.controllable`), and physical regimes (`macroscopic.mechanics`, `electromagnetism`, etc.).
- `src/runtime/`: `WorldRuntime.ts` runtime simulation engine with 1-frame NaN/Inf rollbacks and state management.
- `src/adapters/`: `InputControllerAdapter.ts` and physics solvers translating schemas and inputs to forces/impulses.
- `src/components/`: `AIPromptBar.tsx`, `VectorOverlayRenderer.tsx`, `EntityInspector.tsx`, Mode Switcher, Chase Camera.
- `src/services/`: `GeminiService.ts` for structured Zod JSON prompt generation.
- `tests/` or `src/**/*.test.ts`: Vitest test suites and Playwright integration tests.

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | R1: Runtime LLM Generation (Gemini Integration) | `AIPromptBar.tsx`, `GeminiService.ts`, strict Zod JSON output, no code injection | None | DONE |
| M2 | R2: Self-Healing Safeguards & 3D Force Vectors | NaN/Inf detection + 1-frame rollback in `WorldRuntime.ts`, dynamic 3D Force/Velocity/Tension vector arrows in `VectorOverlayRenderer.tsx` | M1 | DONE |
| M3 | R3: Universal Capabilities, Multi-Regime Schemas & Entity Inspector | `physics.thruster`, `physics.spring` Zod schemas + solvers, physical regimes, `EntityInspector.tsx` Zod transactions | M2 | IN_PROGRESS |
| M4 | R4: Generalized Input Mapper & Dual-Mode Playback | `input.controllable` schema, `InputControllerAdapter.ts` WASD/gamepad mapping, Mode Switcher ("Analyze Lab" vs "Play Game"), Chase Camera | M3 | PLANNED |
| M5 | E2E Testing, Build & Live Browser Verification | 100% vitest pass, zero tsc/vite build errors, live browser visual & interaction verification (Play, Reset, Install, Undo, Redo, WASD play mode, AI prompt generation) | M1, M2, M3, M4 | PLANNED |

## Interface Contracts
### GeminiService ↔ WorldRuntime
- `GeminiService.generateWorld(prompt: string): Promise<WorldDocument>`
- Validates prompt response against Zod `WorldDocumentSchema`. Rejects any non-JSON or invalid schema.

### WorldRuntime Self-Healing
- `WorldRuntime.step(dt: number)`: Evaluates state. If any position, velocity, or orientation contains NaN/Infinity, restores previous frame valid state cleanly.

### VectorOverlayRenderer ↔ WorldRuntime
- Computes 3D arrows for active forces (thrusters, springs, gravity, tension) and velocity vectors for entities in world coordinates.

### InputControllerAdapter ↔ WorldRuntime
- `InputControllerAdapter.update(inputState, runtime)`: Reads `input.controllable` schema on entities, listens to keyboard/gamepad state, applies forces/impulses to target thrusters/rigid bodies.
