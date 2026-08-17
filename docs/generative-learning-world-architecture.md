# Generative Learning World Intelligence

## Audit summary (2026-08-17)

The previous AI path was a physics-oriented prompt router rather than a generative learning-world system. `GeminiService` and `ExperimentIntentClassifier` each made raw REST calls, while `WorldPlanner` also owned model access. A single, very large authoring prompt mixed conversation, routing, domain archetypes, compilation examples, and markdown parsing. When model access failed, production behavior could silently fall through to keyword ladders and canned world templates. The compiler therefore optimized for matching known terms and filling a fixed scene shape, not for deciding what a learner needed to experience.

The prior system had two assets worth preserving: the canonical Semantic World Document was already the durable source of truth, and `replaceWorld` already built and parity-checked a candidate runtime before swapping it in. The refactor keeps those ownership boundaries.

## Current ownership model

```text
Learner request + current world + interaction history + learner episode
    -> World Designer (semantic LearningWorldIntent)
    -> Compiler Assistant (capability-backed WorldDocument or typed UNSUPPORTED_CAPABILITY)
    -> deterministic migrate / Zod validate / cross-reference validate / normalize
    -> candidate WorldRuntime + adapter projection-parity check
    -> atomic runtime swap
    -> actual rendered-canvas screenshot
    -> Visual Critic (multimodal rubric)
    -> at most one intent revision + recompile + revalidate + rescreenshot
```

Gemini never owns the runtime. It proposes typed semantic data. The Semantic World Document remains authoritative; Rapier, the causal-model runtime, Web Audio, React, R3F, and Three.js remain replaceable projections. No model response is installed until the complete candidate passes deterministic schema, semantic, construction, and projection checks.

## Model boundary and role separation

The browser-side `WorldIntelligence` facade sends typed operations to the same-origin `/api/world-intelligence` endpoint. The Worldmatica backend validates an exhaustive operation union, selects the role prompt and output schema, and invokes the server-only `GeminiModelClient` through the official `@google/genai` SDK. The boundary owns model allowlisting, JSON-schema response constraints, local Zod parsing, abort/timeout behavior, bounded transient retries, usage/latency traces, and inline media. Product operations remain separated:

- World Designer: learns the concept, learner assumptions, causal structure, useful manipulations, observables, misconceptions, counterfactuals, and mastery evidence before choosing a scene.
- Compiler Assistant: maps a semantic intent only onto the documented capability manifest. It returns typed unsupported-capability results instead of pretending an unavailable engine exists.
- Validation Reviser: receives deterministic failures and revises the compilation; it does not weaken validators.
- Visual Critic: sees pixels from the running viewport plus semantic/runtime evidence and scores the result on the shared evaluation rubric.
- Learner Modeler: turns episode evidence into an explicit learner-model update.
- Experiment Director: selects an evidence-producing next experiment and must provide a revised semantic intent for any world-changing action.
- World Author and Experiment Intent Classifier: handle bounded incremental commands and follow-up interpretation without sharing the world-design prompt.

Role prompts live together in `src/core/ai/prompts.ts`; operation schemas live in `src/core/ai/intelligenceSchemas.ts`; the server dispatcher lives in `server/ai/executeWorldIntelligence.ts`. The browser never sends a system prompt or output schema and never imports the Gemini SDK. The old raw REST callers and live monolithic prompt were removed. The old planner/template stack remains reachable only as an explicit deterministic unit-test or opt-in development fixture; it is not a production model fallback.

## Credentials and deployment

- Local development: set `GEMINI_API_KEY` only in the server process environment. A gitignored local `.env` is supported, but only the non-`VITE_` name is read by the backend.
- Production: deploy the combined Node/static image to Cloud Run with `WORLDMATICA_GEMINI_AUTH_MODE=vertex-adc`, `GOOGLE_CLOUD_PROJECT`, and `GOOGLE_CLOUD_LOCATION`. The official SDK obtains Application Default Credentials from the attached least-privilege runtime service account; no Gemini API key is injected into the production container.
- Forbidden: `VITE_GEMINI_API_KEY`, Vite `define`, browser globals, key-entry UI, localStorage, committed environment files, Firebase Hosting static assets, downloaded service-account private keys, and production API-key secret injection.
- A former client-exposed key must be revoked and its Secret Manager version destroyed rather than reused.

## Domain-general capability compilation

The existing renderer and Rapier adapter still implement spatial mechanics. Three new canonical capabilities cover non-spatial causal experiences without admitting arbitrary generated code:

- `simulation.causalModel`: explicit parameters, states, units, ranges, fixed integration step, and an exhaustive relationship union (`linear`, `inverse-square`, `first-order-response`, `logistic-growth`, `selection`, `harmonic-sum`).
- `visual.graph`: a typed time-series projection of causal-model states.
- `audio.oscillatorBank`: a typed Web Audio projection driven by a declared causal parameter.

These capabilities let the designer choose 3D only when spatial structure is educationally necessary. The same compiler can instead create graphs, causal networks, or sound-driven experiments. Cross-reference validation rejects missing state/parameter links, duplicate identifiers, invalid ranges, and undocumented meanings.

## Learner loop

The app records play, reset, parameter changes, predictions, explanations, observations, conceptual errors, and mastery signals as a typed `LearnerEpisode`. A generated world includes an experiment closure: prediction, manipulation, observable evidence, and mastery evidence. Adaptation is evidence-gated; with insufficient interaction the app does not invent a learner diagnosis. With evidence, the Learner Modeler and Experiment Director may expose a variable, introduce a perturbation/noise/boundary condition, remove a visual aid, create a counterexample, reverse the scenario, ask for a prediction, or move to a quantitative representation. Any changed world goes back through compilation and atomic validation.

## Correction bounds and failure behavior

Compilation has at most two model revisions after deterministic validation failure. Render critique has at most one correction pass. Network and rate-limit retries are bounded to three attempts at the SDK boundary. There is no recursive self-rewrite and no silent production fallback to a canned world. If validation, compilation, capability support, or model access fails, the current valid runtime remains active and diagnostics retain the failure evidence.

## Debug trace

The diagnostics panel exposes the full intelligence trace: Gemini role, request type, response receipt, requested model, operation sequence, attempts, per-stage latency, token usage when supplied by Gemini, parsed structured outputs, validation failures, visual-critic scores/issues and correction decision, learner episode, fallback status, final status, aggregate call economics, and time-to-first-experiment milestones. Screenshot logging includes MIME type, image-presence evidence, dimensions through the capture artifact, and encoded byte count so a live run can prove that actual viewport pixels reached the server-side multimodal request.

## Intentional limitations

- The causal relationship union is deliberately finite. A concept that cannot be represented faithfully must return `UNSUPPORTED_CAPABILITY` until a reviewed schema/adapter/contract-test change extends it.
- Audio starts only after a learner gesture because browsers block unsolicited playback.
- The deterministic legacy planner and fixtures remain for offline unit contracts, but normal production requests require configured Gemini access and never present fixture output as live intelligence.
- Visual critique improves representation and pedagogy; it cannot override canonical validation or runtime parity.
