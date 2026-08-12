## 2026-08-01T13:59:24Z
You are the Worker for Milestone 1 (R1: Runtime LLM Generation / Gemini Integration) of the Learn Magically Physics & STEAM Game Engine project at /Users/mbp16_2022_m1max/MyTests/gemini-test-3d.
Your working directory is: /Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_worker_m1/

MANDATORY INTEGRITY WARNING:
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A Forensic Auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

Context and Design Specs:
Read the design specifications authored by the M1 Explorers:
- `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m1_1/handoff.md` (GeminiService.ts architecture)
- `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m1_2/handoff.md` (AIPromptBar.tsx UI design)
- `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_explorer_m1_3/handoff.md` (Test specifications)

Your Tasks:
1. Implement extensions in `src/core/ai/GeminiService.ts`:
   - Extend `GeminiResponse` to include `newWorldDocument?: CanonicalWorldDocument`.
   - Update system instructions in `callGeminiAPI` to handle dual markdown blocks (`world_document` and `world_command`).
   - Implement zero-eval Zod schema parsing/validation (`WorldDocumentAuthoringSchema` and `WorldCommandSchema`).
   - Expand `parseIntentFallback(prompt, document)` for world creation prompts ("create a rocket world", "build a lunar lander", "create skateboard world"), entity creation ("add a thruster cart"), entity updates ("make skateboard heavier"), and module installation/uninstallation ("install friction painter", "remove velocity vector").
2. Implement `src/components/AIPromptBar.tsx` and `src/components/AIPromptBar.css`:
   - Floating glassmorphic prompt bar at bottom center with quick example prompt chips.
   - Handles input, loading state, error/success toast notifications.
   - Dual-mode dispatch: incremental commands (`runtime.dispatchCommand`) vs full world replacements (`replaceWorld()`).
   - Integrates with Zustand store (`activePanel`) for side panel toggle.
3. Integrate `AIPromptBar` into `src/ui/NotebookUI.tsx` and `src/App.tsx`:
   - Render `<AIPromptBar runtime={runtime} onWorldReplace={onWorldReplace} />` in `NotebookUI.tsx`.
   - Pass `onWorldReplace` handler from `App.tsx`.
4. Create test files and verify:
   - `src/core/ai/GeminiService.test.ts`
   - `src/components/AIPromptBar.test.tsx` (or `src/ui/AIPromptBar.test.tsx`)
   - Run `npm test -- --run` to verify 100% test pass.
   - Run `npm run build` (`tsc -b && vite build`) to verify zero build/type errors.
5. Write your implementation handoff report to `/Users/mbp16_2022_m1max/MyTests/gemini-test-3d/.agents/teamwork_preview_worker_m1/handoff.md` with build & test output, and send a message back to the orchestrator (236a1923-6cb9-4754-a01c-5d9d36a677cb).
