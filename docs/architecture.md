# Architecture

The Spatial Notebook utilizes a strictly decoupled, unidirectional ownership model. 

## Ownership Model

```
Semantic World Document (Validated Canonical JSON)
        ↓
Command and Transaction Layer (Undo/Redo, Event sourcing)
        ↓
World Runtime
├── Observable Graph (Data propagation and subscriptions)
├── Module Runtime (Installs dynamic behaviors, lenses)
├── Interaction Runtime (Affordances)
├── Simulation Clock (Tick management)
└── Adapters (e.g., RapierPhysicsAdapter)
        ↓
Presentation Adapter (React Three Fiber)
        ↓
Three.js Render
```

## Model Access Boundary

```text
Browser (typed semantic inputs, learner evidence, viewport pixels)
        ↓ same-origin /api/world-intelligence
Worldmatica backend (operation allowlist, Zod request validation, role prompts)
        ↓
server/ai/GeminiModelClient (official SDK + explicit server authentication)
        ↓
Gemini API
```

The frontend must never import `@google/genai`, construct `GoogleGenAI`, read a Gemini credential, or accept one through UI/localStorage. Local development may supply `GEMINI_API_KEY` only to the Node/Vite server process. Production sets `WORLDMATICA_GEMINI_AUTH_MODE=vertex-adc` and uses the Cloud Run runtime service account through Application Default Credentials; no Gemini API key is a Vite build argument, Firebase Hosting asset, or production container environment variable.

## Atomic World Loading Pipeline

Worlds must be loaded transactionally to prevent partial initialization states if a schema or adapter fails.

1. **Migrate**: `RawWorldDocument` → `ValidatedWorldDocument`
2. **Validate**: Apply strict Zod schema checking.
3. **Cross-reference Validation**: Ensure semantic validity (e.g., target entities exist).
4. **Normalize**: `ValidatedWorldDocument` → `CanonicalWorldDocument` (e.g., euler to quaternion). Emits `NormalizationNotices`.
5. **Candidate Construction**: Build a temporary `WorldRuntime` instance using the canonical document.
6. **Projection Parity Validation**: Check that all expected entities and physics bodies actually initialized properly.
7. **Atomic Swap**: If valid, replace the `activeRuntime` and dispose the previous runtime. If invalid, discard the candidate and retain the previous valid runtime.

## Reconstruction
Undo/Redo should be implemented by reconstructing the runtime from the serialized active document plus the transaction stack. Tests must prove that a fully destroyed and reconstructed runtime yields a semantically equivalent state (not necessarily matching transient UUID handles).
