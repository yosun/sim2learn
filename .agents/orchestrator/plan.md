# Orchestrator Master Plan

## Overview
This plan coordinates the implementation, testing, verification, and live browser validation for the "Learn Magically Multi-Regime Physics & STEAM Game Engine".

## Execution Strategy (Project Pattern)
1. **Phase 0: Exploration**: Dispatch 3 Explorers to inspect existing codebase (`src/`, `tests/`, `package.json`, `vite.config.ts`, existing schema, runtime, components), examine architecture, current tests, and missing pieces for R1, R2, R3, R4.
2. **Milestone 1 (R1 - Runtime LLM Generation)**:
   - Implement / refine `GeminiService.ts` for structured Zod JSON prompt generation (Gemini 3.1 Pro / 3.6 Flash API/mock fallback).
   - Implement `AIPromptBar.tsx` UI component for prompt input, loading states, and error handling.
   - Ensure strict Zod schema validation of AI output with zero code injection risk.
3. **Milestone 2 (R2 - Self-Healing Safeguards & 3D Force Vectors)**:
   - Implement self-healing physics guards in `WorldRuntime.ts` (detect NaN/Inf, 1-frame rollback).
   - Implement dynamic 3D Force, Velocity, and Tension vector arrows in `VectorOverlayRenderer.tsx`.
4. **Milestone 3 (R3 - Universal Capabilities, Multi-Regime Schema & Entity Inspector)**:
   - Canonical Zod schemas and physics solvers for `physics.thruster`, `physics.spring`.
   - Pluggable physical regime declarations (`macroscopic.mechanics`, `electromagnetism`, `chemistry`, `quantum`, `relativity`).
   - `EntityInspector.tsx` for real-time Zod transaction editing of entity physical properties.
5. **Milestone 4 (R4 - Generalized Input Mapper & Dual-Mode Playback)**:
   - Canonical `input.controllable` Zod schema and `InputControllerAdapter.ts` for key/gamepad mapping to forces/impulses.
   - Top-bar Mode Switcher ("Analyze Lab Mode" vs "Play Game Mode").
   - Chase Camera implementation in Play Game Mode.
6. **Milestone 5 (E2E Testing, Build & Live Browser Verification)**:
   - 100% vitest suite execution and pass.
   - `npm run build` (`tsc -b && vite build`) zero error verification.
   - Live browser interaction testing (Play, Reset, Install, Undo, Redo, WASD play mode with chase camera, AI prompt generation).

## Subagent Dispatch Policy
For each Milestone, run the full Project Pattern Iteration Loop:
- **3 Explorers** (teamwork_preview_explorer) to analyze requirement and plan changes.
- **1 Worker** (teamwork_preview_worker) to implement changes and run vitest/build.
- **2 Reviewers** (teamwork_preview_reviewer) for independent code review and test execution.
- **2 Challengers** (teamwork_preview_challenger) for empirical testing and edge case validation.
- **1 Auditor** (teamwork_preview_auditor) for Forensic Integrity Audit (BINARY VETO).
- **Gate Evaluation**: Proceed only when all criteria pass and Auditor verdict is CLEAN.
