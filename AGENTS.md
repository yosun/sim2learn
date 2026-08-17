# Spatial Notebook Agent Instructions

Read this file before changing the project. Spatial Notebook is an AI-native educational platform whose interactive worlds are durable, declarative data—not generated application code.

## Product Invariants

1. **The Semantic World Document is authoritative.** Authored data, canonical data, runtime simulation, React state, Three.js/R3F objects, Rapier bodies, and audio state are separate. Renderers and simulators are disposable projections of the validated document.
2. **Gemini proposes typed data; it never owns runtime truth.** The browser calls only Worldmatica-owned backend operations. Privileged credentials, `GoogleGenAI`, role prompts, multimodal request construction, and structured-output enforcement are server-only; use `GEMINI_API_KEY` only for local server development and Cloud Run Application Default Credentials through the attached runtime service account in production—never `VITE_*`, frontend storage, static assets, downloaded service-account keys, or production API-key injection. Model output must pass the same compiler as human edits. Never execute model-authored code or use `eval`, and never silently fall back to canned production worlds.
3. **Every capability has one canonical Zod schema.** Infer TypeScript types with `z.infer`; do not maintain parallel handwritten types. Use exhaustive discriminated unions and `assertNever`, never `Record<string, unknown>` for canonical capability data.
4. **Semantics must be explicit.** Adapters may not invent undocumented meanings or physically meaningful defaults. Units, frames, shapes, transforms, and rotations must be unambiguous; normalize accepted authoring rotations to quaternions before runtime entry.
5. **Learning design precedes presentation.** Define the learner experience and causal relationship before choosing a medium. 3D is optional: use graphs, sound, networks, timelines, or other typed views when they teach better. Represent unavailable behavior as typed unsupported capability—never as decorative fake machinery.
6. **Every learner manipulation is executable.** Controls and affordances must map to typed capabilities and produce observable state changes. Metadata is descriptive only and must not smuggle runtime behavior.
7. **World loading is atomic.** The pipeline is: intent → compile → deterministic migration, validation, reference checking, and normalization → candidate adapters and parity checks → atomic swap. Any failure preserves the previous valid runtime; never partially install a world or weaken validators to accept bad output.
8. **Model correction is bounded and evidence-based.** Return structured failures for a finite number of revisions. No recursive self-rewriting. Visual critique must receive the actual rendered canvas plus relevant state/evidence, and any correction must re-enter the full pipeline.
9. **Learner evidence is typed and causal.** Episodes record actions, predictions, observations, explanations, errors, and mastery evidence. Adaptation must be grounded in that record; clicks alone are not mastery. Modified experiments use the same compiler and atomic-loading path.

## Definition of Done

- A new capability includes its Zod schema, exhaustive adapter projections, migrations when needed, and contract tests for validation, reconstruction, and projection parity.
- A new module includes install, uninstall, undo, redo, reconstruction, and Playwright coverage.
- Do not report a feature complete from tests alone. Run the app, inspect the rendered world, exercise Play, Reset, Install, Uninstall, Undo, and Redo, confirm diagnostics/parity, and verify the browser console has no errors or warnings.
- Claims about live Gemini or multimodal behavior require an actual model-backed browser run; mocks only prove the mocked path.

## Required References

Consult the relevant documents before modifying a subsystem:

- `docs/architecture.md` — authority, ownership, and pipeline
- `docs/world-format.md` — document stages, schema, and migration
- `docs/capability-contracts.md` — rendering and physics contracts
- `docs/generative-learning-world-architecture.md` — Gemini, compilation, evidence, and correction loops
- `docs/definition-of-done.md` — completion checklist

## Deployment Workflow for Agents

Treat `.kiro/gcp-project.json` as the sole non-secret deployment target. Before any GCP or Firebase operation, read it and confirm that it agrees with `.firebaserc` and `firebase.json`. Every direct `gcloud` command must pass that configured `--project`; Cloud Run commands must also pass the configured region and service. Do not rely on mutable gcloud defaults, infer a target from another workspace, hard-code release settings in new scripts, or manually reconstruct the production topology with ad hoc CLI commands.

For Worldmatica releases:

1. Read [docs/deployment.md](docs/deployment.md), run `npm run release:preflight`, and resolve any mismatch before changing cloud resources.
2. `npm run deploy` is the canonical full production release command. It runs the quality gate, deploys an ADC-configured Cloud Run candidate at zero traffic, validates candidate readiness, promotes the candidate, deploys Firebase Hosting, and runs non-billable public smoke checks. Run it only when the user explicitly asks to deploy this workspace.
3. Do not use `npm run deploy -- --live-model` unless the user explicitly approves a billable real Gemini smoke request. The normal deploy deliberately avoids model spend.
4. When staged inspection is requested, use `npm run release:candidate`; promote only with `npm run release:promote -- --revision=REVISION --approve-production`, then use `npm run release:hosting -- --approve-production`. Use `npm run release:rollback -- --revision=PREVIOUS_REVISION --approve-production` for a Cloud Run rollback.
5. After any release, run `npm run release:verify`. Report live Gemini success only after an explicitly opted-in model request or an actual model-backed browser run succeeds. A readiness response alone proves configuration, not provider access.

Production Gemini access must remain `vertex-adc` through the configured Cloud Run runtime service account. Never reintroduce `GEMINI_API_KEY` Secret Manager injection, browser credentials, service-account key files, or a direct browser-to-Gemini path. The release tool validates the Hosting rewrite, Cloud Run ADC readiness, and protected diagnostics boundary; preserve those checks rather than bypassing them.
