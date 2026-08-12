# Handoff Report — Explorer 3: Test Strategy for Milestone 1 (R1 Runtime LLM Generation)

## 1. Observation

Direct observations from the repository (`/Users/mbp16_2022_m1max/MyTests/gemini-test-3d`):

### A. Testing Environment (`package.json`, `vite.config.ts`)
- `package.json` (lines 30-41): Dev dependencies include `vitest` (`^4.1.10`), `@testing-library/react` (`^16.3.2`), `jsdom` (`^30.0.0`), and `oxlint` (`^1.71.0`). `npm test` script maps to `"vitest"`.
- `vite.config.ts` (lines 1-8): Configured with `@vitejs/plugin-react`.

### B. Existing Document & Runtime Tests
- `src/core/document/pipeline.test.ts` (lines 1-53):
  - Line 6: `it('validates a strictly authored document', ...)` verifies `validateWorldDocument(goldenDocument)`.
  - Line 13: `it('normalizes the valid document into canonical format', ...)` verifies conversion of `Euler` rotation (`{ type: 'euler', order: 'XYZ', unit: 'rad', value: [0, 0, 0] }`) into normalized `Quaternion` (`type: 'quaternion'`).
  - Line 32: `it('golden document parses as strictly canonical with NO notices', ...)` verifies zero normalization notices on golden document.
  - Line 40: `it('throws on semantic incompatibility', ...)` verifies semantic failure when a dynamic rigid body is missing `massKg`.
- `src/core/runtime/WorldRuntime.test.ts` (lines 1-100):
  - Line 33: `it('rejects automatic binding when ambiguous', ...)` verifies preview error on ambiguous module target binding.
  - Line 50: `it('succeeds explicit binding and cleanly uninstalls on undo', ...)` verifies command preview, `dispatchCommand`, observable graph registration, and clean removal on `undo()`.
  - Line 79: `it('calculates derived observable value correctly when module is installed', ...)` verifies derived kinetic energy calculation: $KE = \frac{1}{2} m v^2 = \frac{1}{2} (2.0) (3^2 + 4^2 + 0^2) = 25$.
- `src/tests/CommandBoundaryCompliance.test.ts` (lines 1-71):
  - Line 14: `it('strictly validates canonical Zod commands before preview or dispatch', ...)` validates `WorldCommandSchema.safeParse`.
  - Line 29: `it('rejects malformed user or AI commands lacking required schema fields', ...)` checks rejection of commands missing required fields (`moduleId`, `moduleVersion`).
  - Line 48: `it('rejects raw JS code injection attempts in command parameters', ...)` tests rejection of malicious script payloads (`<script>alert("hacked")</script>`).
  - Line 58: `it('ensures GeminiService fallback intent parser generates canonical Zod compliant commands', ...)` tests fallback prompt resolution.

### C. Existing LLM Generation & AI UI Code
- `src/core/ai/GeminiService.ts` (lines 1-224):
  - Line 18: `public static async processUserPrompt(history, document)` checks for API key (`import.meta.env.VITE_GEMINI_API_KEY` or `window.GEMINI_API_KEY`). Calls `callGeminiAPI` if key present, else delegates to `parseIntentFallback`.
  - Line 38: `private static async callGeminiAPI(...)` sends request to Gemini 1.5 Flash endpoint, parses markdown JSON code block (`/```json\n([\s\S]*?)\n```/`), constructs candidate command, validates via `WorldCommandSchema.safeParse(candidateCommand)`, and returns clean conversational text with optional `WorldCommand`.
  - Line 143: `private static parseIntentFallback(prompt, document)` provides deterministic offline fallback for keywords (`friction`, `vector`/`velocity`, `challenge`, `potential`/`gravity`, `remove`/`uninstall`/`turn off`).
- `src/ui/NotebookUI.tsx` (lines 24-28, 70-111, 357-469):
  - Inline state and handler logic (`chatMessages`, `aiInputText`, `isGenerating`, `handleAskGemini`, `commitAiCommand`).
  - AI Creator Assistant UI tab rendering message thread, candidate command preview box, status indicator (`Valid Canonical Schema`), and `Commit Contribution` button.

---

## 2. Logic Chain

1. **Test Infrastructure Selection**:
   The project uses `vitest` with `jsdom` and `@testing-library/react`. All new unit tests for `GeminiService.ts` and component tests for `AIPromptBar.tsx` should use Vitest (`describe`, `it`, `expect`, `vi.fn`, `vi.spyOn`, `vi.stubGlobal`) and `@testing-library/react` (`render`, `screen`, `fireEvent`, `waitFor`).

2. **GeminiService Architecture & Test Requirements**:
   - `GeminiService` has two main code paths: the live HTTP API parser (`callGeminiAPI`) and the deterministic schema intent parser (`parseIntentFallback`).
   - `callGeminiAPI` requires fetch mocking (`vi.stubGlobal('fetch', ...)` or `vi.spyOn(globalThis, 'fetch')`) to test JSON block extraction, text cleaning, API key lookup, HTTP errors, and Zod validation failures without real network requests.
   - Security invariants dictate that AI output must never introduce imperative code injection or raw JS execution. Tests must explicitly verify that malformed or malicious AI responses are safely rejected by Zod schema validation.

3. **AIPromptBar Component Architecture & Test Requirements**:
   - `AIPromptBar.tsx` (or `AICreatorPanel`) represents the interactive UI boundary for user prompt entry and AI response display.
   - Component testing requires rendering with a mock `WorldRuntime` instance and mocking `GeminiService.processUserPrompt`.
   - Test cases must verify all key UI states: idle/initial render, user input change, prompt submission, loading/generating state, command preview display with Zod status indicator, and commit button execution.

---

## 3. Caveats

- **API Key & Network Isolation**: Automated test suites in CI or offline environments will not have access to real Gemini API credentials. All unit tests for `callGeminiAPI` MUST mock `fetch` response payloads.
- **Component Granularity**: Currently AI chat logic is inline within `NotebookUI.tsx` (lines 357-469). Creating `AIPromptBar.tsx` as a standalone component will isolate prompt entry, loading states, and proposal previews for clean unit/component testing.
- **Mocking WorldRuntime**: Component tests for `AIPromptBar` need a minimal mock or real `WorldRuntime` initialized with `goldenDocument` to verify `previewCommand` and `dispatchCommand` behavior.

---

## 4. Conclusion & Test Specifications

### A. Unit Test Specifications: `GeminiService.test.ts`

Target File: `src/core/ai/GeminiService.test.ts`
Tested Unit: `src/core/ai/GeminiService.ts`

#### 1. API Response Parsing (`callGeminiAPI`)
- `test_gemini_api_parses_json_command_block`: Mock `fetch` returning Gemini API payload with markdown ```json block containing `moduleId`, `targetEntityId`, `reasoning`, `author`. Verify response contains parsed `command` (`type: "module.install"`), stripped conversational text, and `suggestedAuthor`.
- `test_gemini_api_handles_text_only_response`: Mock `fetch` returning conversational response without markdown JSON block. Verify return object has `text` set and `command` as `undefined`.
- `test_gemini_api_cleans_markdown_json_from_text`: Verify that the ```json...``` block is completely removed from `textResult`, returning clean user-facing prose.
- `test_gemini_api_resolves_api_key_from_env_or_window`: Verify API key fallback between `import.meta.env.VITE_GEMINI_API_KEY` and `window.GEMINI_API_KEY`.
- `test_gemini_api_handles_http_errors_gracefully`: Mock `fetch` returning HTTP 500 or 401. Verify `callGeminiAPI` returns `null` so `processUserPrompt` falls back to `parseIntentFallback`.

#### 2. Schema Validation & Command Boundary Integrity
- `test_gemini_api_validates_command_with_zod_schema`: Verify candidate command from AI payload is validated against `WorldCommandSchema`.
- `test_gemini_api_rejects_command_with_invalid_fields`: Mock AI response returning JSON missing required `moduleId` or with unknown `type`. Verify Zod validation fails, command is set to `undefined`, and warning is logged without throwing.
- `test_gemini_api_ensures_quaternion_rotation_format`: Ensure commands involving transforms conform to `EulerSchema` or `QuaternionRotationSchema` and reject raw unlabelled rotation arrays.
- `test_gemini_api_populates_contribution_metadata`: Verify candidate command includes `contribution.author` and `contribution.message`.

#### 3. Fallback Intent Parser (`parseIntentFallback`)
- `test_fallback_friction_intent`: Prompt "paint friction on ramp" -> returns command with `moduleId: "interaction.frictionPainting"` and `target: "ramp-1"`.
- `test_fallback_velocity_intent`: Prompt "show velocity vector" -> returns command with `moduleId: "lens.velocityVector"` and `target: "skateboard-1"`.
- `test_fallback_kinetic_energy_intent`: Prompt "track kinetic energy" -> returns command with `moduleId: "physics.energy.kinetic"` and `target: "skateboard-1"`.
- `test_fallback_potential_energy_intent`: Prompt "track potential energy" -> returns command with `moduleId: "physics.energy.potential"`.
- `test_fallback_challenge_intent`: Prompt "add timer challenge" -> returns command with `moduleId: "lens.challenge"`.
- `test_fallback_uninstall_intent`: Prompt "turn off kinetic energy" when module installed -> returns command with `type: "module.uninstall"` and matching `installationId`.
- `test_fallback_non_matching_uninstall`: Prompt "turn off unknown" when no modules match -> returns text notification without command.
- `test_fallback_greeting`: Prompt "hello" or "hi" -> returns friendly conversational text without proposing command.
- `test_fallback_missing_target_entity_fallback`: Prompt referencing non-existent entity -> falls back to first available entity in document.

#### 4. Code Injection & Safety Prevention
- `test_code_injection_script_tags_in_prompt_or_response`: Submit prompt containing `<script>alert("xss")</script>`. Verify payload is sanitized/escaped as string data in Zod schema and never evaluated.
- `test_code_injection_eval_or_function_payloads`: Mock AI returning JSON with `"eval": "console.log(1)"` or `"__proto__": {}`. Verify strict Zod parsing strips unrecognised properties and prevents prototype pollution.

---

### B. Component Test Specifications: `AIPromptBar.test.tsx`

Target File: `src/ui/AIPromptBar.test.tsx`
Tested Component: `src/ui/AIPromptBar.tsx`

#### 1. Initial Render & Layout
- `test_prompt_bar_renders_input_and_send_button`: Render `AIPromptBar` with mock `runtime`. Verify text input (`placeholder="Ask Gemini..."`), Send button, header, and initial assistant greeting are present.
- `test_prompt_bar_renders_quick_suggestion_chips`: Verify suggestion chips ("Paint friction on ramp", "Track kinetic energy") appear on initial state.
- `test_prompt_bar_send_button_disabled_when_input_empty`: Verify Send button is disabled when input text is empty or contains only spaces.

#### 2. User Interaction & Prompt Submission
- `test_prompt_bar_updates_input_value_on_change`: Fire change event on text input. Verify input value updates.
- `test_prompt_bar_submits_on_send_click_or_enter`: Type prompt and click Send (or press Enter). Verify `GeminiService.processUserPrompt` is called with chat history and document.
- `test_prompt_bar_clears_input_on_submit`: Verify text input is cleared immediately after submission.
- `test_prompt_bar_appends_user_message_to_chat`: Verify user message appears in chat message list.

#### 3. Loading & Generating State
- `test_prompt_bar_shows_loading_indicator_during_generation`: Mock `GeminiService.processUserPrompt` with delayed promise. Verify "Gemini is thinking..." indicator displays.
- `test_prompt_bar_disables_input_and_send_during_generation`: Verify input and send button are disabled while generation is in progress.

#### 4. Command Preview Box & Zod Validation Rendering
- `test_prompt_bar_renders_command_preview_card`: When AI returns response with `command`, verify preview box renders formatted JSON.
- `test_prompt_bar_shows_valid_schema_badge`: Verify green "Valid Canonical Schema" status badge renders when `commandPreview.valid === true`.
- `test_prompt_bar_commit_button_enabled_for_valid_command`: Verify "Commit Contribution" button is enabled for valid previews.
- `test_prompt_bar_commit_button_disabled_for_invalid_command`: Verify "Commit Contribution" button is disabled when `commandPreview.valid === false`.

#### 5. Command Execution & Commit Handling
- `test_prompt_bar_dispatches_command_on_commit_click`: Click "Commit Contribution". Verify `runtime.dispatchCommand(command)` is called with exact `WorldCommand`.
- `test_prompt_bar_clears_preview_after_commit`: Verify command preview box is removed or disabled after commit to prevent duplicate dispatches.

#### 6. Accessibility & ARIA Compliance
- `test_prompt_bar_has_accessible_aria_labels`: Verify input has `aria-label="AI Prompt Input"` and buttons have accessible names.

---

## 5. Verification Method

To independently verify these test specifications once implemented:

1. **Execute Complete Test Suite**:
   ```bash
   npm test
   ```
2. **Execute GeminiService Unit Suite Specifically**:
   ```bash
   npx vitest run src/core/ai/GeminiService.test.ts
   ```
3. **Execute AIPromptBar Component Suite Specifically**:
   ```bash
   npx vitest run src/ui/AIPromptBar.test.tsx
   ```
4. **Verification Criteria**:
   - 100% test pass rate with zero failures.
   - Zero console errors or unhandled promise rejections.
   - Strict Zod schema compliance verified for all AI output parsing.
