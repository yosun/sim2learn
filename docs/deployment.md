# Worldmatica production release

Worldmatica is a two-part release in the verified `learnmagical-app` Google Cloud project:

- **Firebase Hosting** serves the browser application at `https://learnmagical-app.web.app`.
- Firebase rewrites `/api/**` to the **Cloud Run** service `worldmatica` in `us-central1`.
- Cloud Run uses its attached runtime service account and Vertex / Gemini Enterprise Agent Platform Application Default Credentials (ADC). Production does **not** use `GEMINI_API_KEY` or a Secret Manager key injection.

The non-secret source of truth is [`.kiro/gcp-project.json`](../.kiro/gcp-project.json). Do not change project, service, region, site, identities, or limits in `package.json`; use the configuration file and let the release tool validate the Firebase files against it.

## One-time environment setup

A project administrator performs this once for a production environment:

1. Create the Cloud Run build and runtime service accounts named in `.kiro/gcp-project.json`.
2. Grant the builder the required Cloud Run build access and the runtime identity `roles/aiplatform.user`.
3. Enable `run.googleapis.com`, `cloudbuild.googleapis.com`, `artifactregistry.googleapis.com`, and `aiplatform.googleapis.com`.
4. Create the Firebase Hosting site named in the configuration and grant deploy access to the release principal.
5. Install and authenticate the Google Cloud and Firebase CLIs:
   ```sh
   gcloud auth login
   firebase login
   ```
6. For local browser tests, install Playwright Chromium once:
   ```sh
   npx playwright install chromium
   ```

Never supply a downloaded service-account JSON key, a `VITE_GEMINI_API_KEY`, or a Gemini API key to the release tooling. Local development may use a gitignored `.env` with `GEMINI_API_KEY`; production uses Cloud Run ADC only.

## Everyday release commands

| Goal | Command | Effect |
| --- | --- | --- |
| Validate configuration, CLI auth, APIs, and service identity | `npm run release:preflight` | Read-only, no model call |
| Run the local release gate | `npm run release:check` | Lint, unit tests, production build/security scan, deterministic browser flow |
| Deploy a Cloud Run candidate | `npm run release:candidate` | Builds and deploys a tagged revision at **0% traffic**, then validates ADC readiness |
| Promote a known candidate | `npm run release:promote -- --revision=REVISION --approve-production` | Moves Cloud Run traffic to that revision |
| Release Hosting | `npm run release:hosting -- --approve-production` | Publishes `dist` and validates the public rewrite |
| Verify the currently public release | `npm run release:verify` | Public title, ADC readiness, and protected diagnostics route; no model call |
| Verify one real typed model request | `npm run release:verify:live` | **Billable** opt-in Gemini smoke request |
| Run the complete release | `npm run deploy` | Candidate → promotion → Hosting → public non-billable smoke |
| Complete release plus real model smoke | `npm run deploy -- --live-model` | Same as above, with one **billable** typed Gemini request |
| Roll back Cloud Run | `npm run release:rollback -- --revision=PREVIOUS_REVISION --approve-production` | Routes Cloud Run traffic back to the named ready revision |

`npm run deploy` is the canonical, deliberate production-release command. Lower-level promotion, Hosting-only deployment, `release:deploy`, and rollback commands retain `--approve-production` so they cannot be invoked accidentally.

## Candidate and promotion flow

Use this when a human needs to inspect a release before it becomes public:

```sh
npm run release:candidate
# Read the printed revision and candidate URL.
npm run release:promote -- --revision=worldmatica-000NN-abc --approve-production
npm run release:hosting -- --approve-production
npm run release:verify
```

The candidate command deploys the current source to a `candidate` Cloud Run tag with no public traffic. It verifies `GET /api/world-intelligence/status` reports `vertex-adc` with the Cloud Run service account before it prints the candidate URL.

## What the release tool guarantees

Before it mutates production, the tool verifies:

- `.kiro/gcp-project.json`, `.firebaserc`, and `firebase.json` agree on the project, Hosting site, Cloud Run service, and rewrite region.
- The required CLIs are present and an active `gcloud` account can access the explicit project.
- Required Cloud APIs are enabled and the current Cloud Run service uses the configured runtime identity.
- The candidate and public API status report `configured: true`, `authenticationMode: "vertex-adc"`, and `secretSource: "cloud-run-service-account"`.
- The Hosting root identifies itself as Worldmatica and production diagnostics remain unavailable (`404`).
- The local gate detects TypeScript/build/test failures and any Gemini credential or server SDK marker in the browser bundle.

The default workflow intentionally does not make a model request. Use `--live-model` only when you explicitly approve the small provider cost. The full learner flow—including an actual visual critic and browser-console inspection—remains a human acceptance step for significant releases.

## Incident and rollback procedure

If the public Hosting verification fails after a release:

1. Keep the failure evidence and do **not** add a browser API key or weaken validation.
2. Roll Cloud Run back to the previous ready revision:
   ```sh
   npm run release:rollback -- --revision=PREVIOUS_REVISION --approve-production
   ```
3. Run `npm run release:verify` again.
4. If the issue is a static Hosting asset, use Firebase Hosting release history to roll the site back to its prior release, then repeat public verification.
5. Record the failing candidate revision and fix it through the normal candidate path.

Cloud Run’s candidate/promotion path makes backend rollback immediate. Firebase Hosting tracks its own release history, so a Hosting rollback must select a known prior Hosting release rather than guessing from a Cloud Run revision.
