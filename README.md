# AI-Native Spatial Notebook

This repository contains the first prototype of a new computational medium: a spatial notebook where ideas become interactive, executable 3D worlds.

## Architecture

This architecture fundamentally separates **Authored State** from **Runtime State**.

*   **Authored State (Semantic World Document):** This is the durable, versionable, diffable source of truth. It contains `entities`, `capabilities`, `modules`, `observables`, and `interactions`. It never contains React component names or Three.js objects.
*   **Runtime State:** This is ephemeral and reconstructable. It includes Rapier handles, simulation time, resolved active modules, and interpolated visual transforms.
*   **Presentation Layer:** React Three Fiber (R3F) and Three.js act purely as a "Presentation Adapter". They read the interpolated state from the Runtime and render it. No authoritative simulation state lives in the R3F scene graph.

### Authored State vs Runtime State

**Authored State** is what you would save to a database or a `.json` file. If a user creates a skateboard and sets its mass to 2.5kg, that is authored state.

**Runtime State** is what happens when you press "Play". The physics engine allocates memory for a rigid body, the simulation steps forward, and velocity is calculated. If the application crashes, the runtime state is lost, but the authored state remains perfectly intact. The runtime state can always be re-derived by feeding the authored state back into the simulation adapters.

## Installing Modules at Runtime

Because the system relies on **Capabilities** rather than concrete classes, modules can be installed at runtime without modifying the base world.

### Example: Installing the Kinetic Energy Module

1. The base world defines a skateboard entity with `hasMass` and `hasVelocity` capabilities.
2. The user requests to add kinetic energy.
3. The system dispatches a `module.install` command:
   ```json
   {
     "type": "module.install",
     "moduleId": "physics.energy.kinetic",
     "bindings": {
       "entity": "skateboard-1"
     }
   }
   ```
4. The `WorldRuntime` receives this command. It looks up the `physics.energy.kinetic` module.
5. The runtime verifies that `skateboard-1` satisfies the required capabilities (`hasMass`, `hasVelocity`).
6. The runtime registers the new derived observable (`skateboard-1.kineticEnergy`) into the `ObservableGraph`.
7. Because it's a derived observable, the graph automatically subscribes to `skateboard-1.mass` and `skateboard-1.velocity`.
8. The UI immediately updates with the new kinetic energy graph. 
**No original world files were modified, no engine classes were patched, and no recompilation was needed.**

## Running the Project

```bash
npm install
npm run dev
```

Run tests with:
```bash
npm run test
```

## Production deployment

Worldmatica deploys through Firebase Hosting at `https://learnmagical-app.web.app`, with same-origin `/api/**` requests rewritten to its Cloud Run Gemini backend. Production Gemini access uses the attached Cloud Run service account (ADC), never a browser or deployment API key.

Use the config-driven release commands rather than ad hoc `gcloud` or Firebase commands:

```bash
npm run release:preflight
npm run release:check
npm run release:candidate
npm run deploy
```

The final command stages and validates a zero-traffic Cloud Run candidate, promotes it, deploys Hosting, and performs non-billable public smoke checks. Add `--live-model` only when you explicitly approve one billable Gemini smoke request. See the full [deployment runbook](docs/deployment.md) for setup, promotion, verification, and rollback.

## Remaining Limitations & Next Architectural Risks

1. **Complex Interaction Resolution:** When a user drags a ramp angle, translating a purely visual screen-space interaction into a declarative `interaction.commit` command that modifies the Authored State, and then efficiently reconciling that change in the Rapier physics adapter, is complex and currently simplified.
2. **Deterministic Physics Replay:** While the command bus logs user intent, guaranteeing perfectly deterministic physics replay across different devices (for features like "undoing" a physics simulation step) requires careful management of Rapier's fixed-point math and random seeds.
3. **Module Sandboxing:** If any creator can publish a module, we need a way to sandbox the `derive` functions of observables so they cannot execute malicious JavaScript or break the graph with infinite loops.
4. **Serialization of Runtime State (Save States):** Currently, only Authored State is serialized. If we want a user to "pause" a simulation mid-air and share it, we must serialize a snapshot of the runtime state and initialize the physics engine from that snapshot.
