# Handoff Report: Milestone 1 (R1 Runtime LLM Generation) — Explorer 1

## 1. Observation

Direct examination of `src/core/ai/GeminiService.ts` and related codebase files reveals the following current state:

### GeminiService.ts Current State (224 lines)
- **API Call Logic (`callGeminiAPI`)**:
  - Targets `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}` via HTTP POST (`GeminiService.ts:74`).
  - Passes system instructions with context of active entities in world and available modules in `ModuleRegistry` (`GeminiService.ts:46-67`).
  - Expects markdown JSON block matching a simplified module command structure:
    ```json
    {
      "moduleId": "...",
      "targetEntityId": "...",
      "reasoning": "...",
      "author": "..."
    }
    ```
  - Only constructs `module.install` commands (`GeminiService.ts:108-119`).
  - Performs Zod validation using `WorldCommandSchema.safeParse(candidateCommand)` (`GeminiService.ts:121`).
  - Does NOT support full `WorldDocument` generation, `entity.create`, `entity.update`, `parameter.set`, or `interaction.commit`.

- **Fallback Intent Parser (`parseIntentFallback`)**:
  - Invoked when `apiKey` is missing or API request fails (`GeminiService.ts:33-35`).
  - Uses basic string keyword matching (`lower.includes(...)`) (`GeminiService.ts:154-199`).
  - Supports only 4 installed modules (`physics.energy.kinetic`, `interaction.frictionPainting`, `lens.velocityVector`, `physics.energy.potential`, `lens.challenge`).
  - Supports only `module.uninstall` (`GeminiService.ts:154-176`) and `module.install` (`GeminiService.ts:208-219`).
  - Lacks handling for world creation prompts like "create a rocket world", "build a lunar lander", or entity modification prompts like "add a thruster cart" or "increase mass of skateboard".

### Zod Schemas & Validation Architecture
- **Document Schemas (`src/core/document/schema.ts`)**:
  - `WorldDocumentAuthoringSchema` / `CanonicalWorldDocumentSchema` validates full document structure: `schemaVersion`, `id`, `name`, `version`, `metadata`, `entities`, `observables`, `installedModules`.
  - Capabilities are discriminated unions (`VisualMeshCapabilitySchema`, `RigidBodyCapabilitySchema`, `ColliderCapabilitySchema`, `SurfaceMapCapabilitySchema`, `FlagCapabilitySchema`).
  - Strict rotation representations: `EulerSchema` (`{ type: "euler", order, unit: "rad", value: [x,y,z] }`) or `QuaternionRotationSchema` (`{ type: "quaternion", value: [x,y,z,w] }`).
- **Command Schemas (`src/core/commands/schema.ts`)**:
  - `WorldCommandSchema` is a discriminated union on `type`:
    1. `entity.create` (`EntityCreateCommandSchema` containing full `EntityDefinitionSchema`).
    2. `entity.update` (`EntityUpdateCommandSchema` containing `entityId` and `patch`).
    3. `parameter.set` (`ParameterSetCommandSchema` containing `observableId` and `value`).
    4. `module.install` (`ModuleInstallCommandSchema` containing `moduleId`, `moduleVersion`, `bindings`, `bindingMode`, `configuration`, `contribution`).
    5. `module.uninstall` (`ModuleUninstallCommandSchema` containing `installationId`).
    6. `interaction.commit` (`InteractionCommitCommandSchema`).
- **Pipeline & Security (`src/core/document/pipeline.ts`)**:
  - Complete validation chain: `migrateWorldDocument` -> `validateWorldDocument` -> `validateSemanticCompatibility` -> `normalizeWorldDocument`.
  - Zero code evaluation (`eval` / `Function()`). All document and command creation is 100% declarative JSON.

---

## 2. Logic Chain

From the observations above, to achieve full Milestone 1 requirements (generating Zod-compliant world documents, supporting all natural language command types, zero-eval validation, and comprehensive offline fallback intents), we derive the following concrete architecture design:

```
[User Prompt]
     │
     ▼
[GeminiService.processUserPrompt]
     │
     ├─── (If API Key Present) ──► [callGeminiAPI] ──► Parse Structured Markdown JSON
     │                                                      │
     └─── (If Offline/No Key) ──► [parseIntentFallback] ────┤
                                                            │
                                                            ▼
                                           ┌──────────────────────────────────┐
                                           │ Zero-Eval Zod Validation Filter  │
                                           └────────────────┬─────────────────┘
                                                            │
                                    ┌───────────────────────┴───────────────────────┐
                                    ▼                                               ▼
                       [Full World Document]                              [World Command]
                     - CanonicalWorldDocument               - entity.create / entity.update
                     - migrate -> validate -> normalize     - module.install / module.uninstall
                                                            - parameter.set
                                    │                                               │
                                    ▼                                               ▼
                      [WorldRuntime.replaceWorld]                     [WorldRuntime.dispatchCommand]
```

### 2.1 Interface & Data Model Extensions

Extend `GeminiResponse` to support returning either a command or a full world document:

```typescript
export interface GeminiResponse {
  text: string;
  command?: WorldCommand;
  newWorldDocument?: CanonicalWorldDocument;
  reasoning?: string;
  suggestedAuthor?: string;
}
```

### 2.2 LLM Prompting & Multi-Type Output Protocol

The system prompt for `callGeminiAPI` must instruct Gemini to select between two distinct markdown JSON response blocks depending on user intent:

1. **Full World Generation** (` ```json world_document `):
   Triggered when prompt asks for a new scene/world (e.g., "create a rocket world", "build a lunar lander").
   Returns complete JSON object conforming to `WorldDocumentAuthoringSchema`.

2. **World Command Execution** (` ```json world_command `):
   Triggered when user asks to add/modify entities, change parameters, or install/uninstall modules.
   Returns a single JSON object conforming to `WorldCommandSchema` (`entity.create`, `entity.update`, `module.install`, `module.uninstall`, `parameter.set`).

#### Gemini System Prompt Specification:
```
You are the LearnMagical Spatial Notebook AI assistant.
Your goal is to help users author, modify, and understand a 3D physical simulation world.

ARCHITECTURAL INVARIANTS & COMPLIANCE RULES:
1. The Semantic World Document is the durable source of truth. Imperative code injection (eval, JS code, Function constructors) is strictly prohibited.
2. All world modifications MUST be expressed as declarative data matching canonical Zod schemas.
3. Rotation representations MUST NOT be unlabelled arrays; use normalized Quaternions [x,y,z,w] or Euler objects { "type": "euler", "order": "XYZ", "unit": "rad", "value": [x,y,z] }.
4. Dynamic rigid bodies (isStatic: false) MUST specify a positive massKg (> 0).
5. Visual mesh & collider shapes must be "box", "sphere", or "cylinder" with sizeMeters or radiusMeters.

Active Entities in world: [{entities}]
Installed Modules: [{installedModules}]
Available Modules in Catalog: [{availableModules}]

If user asks to CREATE A NEW WORLD (e.g. "create a rocket world", "build a lunar lander"):
Include a markdown JSON block:
```json world_document
{
  "schemaVersion": "0.2.0",
  "id": "world.customId",
  "name": "World Name",
  "version": 1,
  "entities": { ... },
  "observables": [ ... ],
  "installedModules": [ ... ]
}
```

If user asks to MODIFY THE WORLD (add entity, update entity, install module, uninstall module):
Include a markdown JSON block:
```json world_command
{
  "type": "entity.create" | "entity.update" | "module.install" | "module.uninstall" | "parameter.set",
  ...
}
```
```

### 2.3 Zero-Eval Validation & Sanitization Pipeline

When parsing Gemini or fallback output:

```typescript
// Parsing world_document block
if (worldDocMatch) {
  const rawDoc = JSON.parse(worldDocMatch[1]);
  const migrated = migrateWorldDocument(rawDoc);
  const validated = validateWorldDocument(migrated);
  validateSemanticCompatibility(validated);
  const normalized = normalizeWorldDocument(validated);
  return { text, newWorldDocument: normalized.document };
}

// Parsing world_command block
if (commandMatch) {
  const rawCmd = JSON.parse(commandMatch[1]);
  const validation = WorldCommandSchema.safeParse(rawCmd);
  if (validation.success) {
    return { text, command: validation.data };
  }
}
```

This guarantees **zero code injection risk** (`eval` / `Function()` are never used).

### 2.4 Comprehensive Offline Fallback Intent Parser Specification

Expand `parseIntentFallback(prompt, document)` to cover key scenario prompts:

#### Scenario 1: World Generation Prompts ("create a rocket world", "build a lunar lander")
- **Prompt**: `"create a rocket world"` / `"build a rocket"`
  - Returns `newWorldDocument` containing:
    - `rocket-pad`: static platform entity (`physics.rigidBody` static, box collider `[8, 0.4, 8]`, color `#444444`).
    - `rocket-1`: dynamic rocket entity (`physics.rigidBody` mass 10.0kg, cylinder collider `[1, 3, 1]`, color `#ef4444`, `hasMass`, `hasVelocity`, `movable`).
    - Installed modules: `core.gravity`, `physics.energy.potential` (bound to `rocket-1`), `lens.velocityVector` (bound to `rocket-1`).
- **Prompt**: `"build a lunar lander"` / `"lunar lander world"`
  - Returns `newWorldDocument` containing:
    - `lunar-surface`: static terrain entity.
    - `lander-1`: dynamic lander entity with leg colliders and thruster setup.
    - Installed modules: `core.gravity` (configured for moon gravity 1.62 m/s²), `physics.energy.potential`, `lens.challenge`.
- **Prompt**: `"reset to skateboard"` / `"create skateboard incline world"`
  - Returns canonical `skateboard.world.json` document.

#### Scenario 2: Entity Creation Commands (`entity.create`)
- **Prompt**: `"add a thruster cart"` / `"add a rocket cart"`
  - Generates `entity.create` command:
    ```json
    {
      "type": "entity.create",
      "entity": {
        "id": "thruster-cart-1",
        "name": "Thruster Cart",
        "transform": { "position": [0, 2, 0] },
        "capabilities": [
          { "id": "tc-mass", "type": "hasMass" },
          { "id": "tc-velocity", "type": "hasVelocity" },
          { "id": "tc-movable", "type": "movable" },
          { "id": "tc-rb", "type": "physics.rigidBody", "isStatic": false, "massKg": 3.0 },
          { "id": "tc-collider", "type": "physics.collider", "shape": { "type": "box", "sizeMeters": [1.2, 0.4, 0.6] }, "friction": 0.05 },
          { "id": "tc-visual", "type": "visual.mesh", "shape": { "type": "box", "sizeMeters": [1.2, 0.4, 0.6] }, "color": "#3b82f6" }
        ]
      }
    }
    ```
- **Prompt**: `"add a target landing pad"` / `"add platform"`
  - Generates `entity.create` command for static landing pad entity.

#### Scenario 3: Entity Update Commands (`entity.update`)
- **Prompt**: `"make skateboard heavier"` / `"set mass of skateboard to 5kg"`
  - Generates `entity.update` command:
    ```json
    {
      "type": "entity.update",
      "entityId": "skateboard-1",
      "patch": { "massKg": 5.0 }
    }
    ```
- **Prompt**: `"change ramp color to blue"`
  - Generates `entity.update` command updating ramp visual mesh color to `#3b82f6`.

#### Scenario 4: Module Management (`module.install`, `module.uninstall`)
- **Prompt**: `"install friction painter"` -> `module.install` (`interaction.frictionPainting`).
- **Prompt**: `"show velocity vectors"` -> `module.install` (`lens.velocityVector`).
- **Prompt**: `"track kinetic energy"` -> `module.install` (`physics.energy.kinetic`).
- **Prompt**: `"add challenge timer"` -> `module.install` (`lens.challenge`).
- **Prompt**: `"uninstall friction painter"` / `"remove velocity vector"` -> `module.uninstall`.

---

## 3. Caveats

1. **API Key Fallback**: The offline fallback intent parser is essential for developer testing and offline execution, but has deterministic keyword routes. The LLM endpoint handles open-ended natural language when an API key is present.
2. **Schema Versioning**: Currently schemaVersion is `"0.2.0"`. `migrateWorldDocument` returns raw documents unchanged; any future schema version jumps will require migration rules.
3. **Capability Discriminated Union**: Any new entity capabilities generated by Gemini must strictly match the Zod discriminated union in `src/core/document/schema.ts` (`visual.mesh`, `physics.rigidBody`, `physics.collider`, `surface.frictionMap`, or flag capabilities).

---

## 4. Conclusion

`GeminiService.ts` can be extended cleanly to support full Zod-compliant `WorldDocument` generation, multi-type natural language commands (`entity.create`, `entity.update`, `module.install`, `module.uninstall`, `parameter.set`), strict zero-eval validation, and a rich offline fallback intent parser.

---

## 5. Verification Method

To independently verify the implementation once coded:

1. **Vitest Unit Test Suite**:
   Create/update `src/tests/GeminiService.test.ts`:
   - Test offline intent parser for world creation prompts: `"create a rocket world"` -> verifies `res.newWorldDocument` passes `CanonicalWorldDocumentSchema.parse()`.
   - Test offline intent parser for `"add a thruster cart"` -> verifies `res.command` passes `WorldCommandSchema.parse()` and `type === "entity.create"`.
   - Test offline intent parser for `"make skateboard heavier"` -> verifies `res.command` type is `"entity.update"`.
   - Test offline intent parser for `"install friction painter"` -> verifies `res.command` type is `"module.install"`.
   - Test zero-eval compliance: assert no `eval` or `Function` calls occur.

2. **Automated Command Execution**:
   Run:
   `npm test` or `npx vitest run src/tests/CommandBoundaryCompliance.test.ts`
