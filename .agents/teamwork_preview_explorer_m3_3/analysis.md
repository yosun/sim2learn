# Architectural Analysis: Entity Inspector & Atomic Zod Transactions (Milestone 3 / R3)

## Executive Summary
This document defines the architectural analysis, gap assessment, UI component design, atomic Zod transaction pipeline, and testing strategy for `EntityInspector.tsx` in the Spatial Notebook.

The Spatial Notebook relies on a strict invariant: **The Semantic World Document is the durable source of truth.** All UI edits must pass through atomic Zod schema validation, semantic cross-reference checks, and quaternion normalization before reaching `WorldRuntime`. Partial or unvalidated mutations are strictly forbidden.

---

## 1. Codebase Survey & Current Implementation Status

### 1.1 Existing Components & Systems Examined
- **`src/components/EntityInspector.tsx`**: Existing inspector component displaying `physics.rigidBody`, `physics.collider`, `physics.thruster`, and `physics.spring` capabilities.
- **`src/core/document/schema.ts`**: Canonical Zod schemas including `Vector3Schema`, `QuaternionSchema`, `EulerSchema`, `TransformSchema`, `CapabilitySchema` (discriminated union of 7 capabilities), `EntityDefinitionSchema`, `WorldDocumentAuthoringSchema`, and `RegimeSchema`.
- **`src/core/document/pipeline.ts`**: Validation pipeline (`validateWorldDocument`, `validateSemanticCompatibility`, `normalizeWorldDocument`).
- **`src/core/runtime/WorldRuntime.ts`**: Runtime engine that holds `this.document`, subscribes to `CommandBus`, reconciles physics adapter, and manages step/rollback self-healing loop.
- **`src/ui/store.ts`**: Zustand global UI state containing `selectedEntityId` and `setSelectedEntityId`.
- **`src/adapters/rendering/WorldRenderer.tsx`**: R3F renderer projecting canonical entities to Three.js meshes.
- **`src/ui/NotebookUI.tsx`**: Top-level HUD and side panels overlay.

### 1.2 Identified Gaps & Architectural Non-Compliance
1. **Missing Entity Hierarchy / Selection UI**:
   - Currently, `EntityInspector.tsx` displays placeholder text when `selectedEntityId` is null, but lacks an inline entity selection dropdown or tree list for selecting entities.
   - `WorldRenderer.tsx` scene meshes do not set `setSelectedEntityId` when clicked in default navigation mode.
2. **Missing Entity Root Transform Inspector & Editor**:
   - `EntityInspector.tsx` currently omits root `transform` editing.
   - Position `[x, y, z]`, rotation (quaternion vs euler), and scale `[sx, sy, sz]` are not exposed.
   - Rotations are not explicitly normalized to Quaternions before entering the document, violating Rule 7 in `AGENTS.md`.
3. **No Capability Lifecycle (Add / Remove Capabilities)**:
   - Users cannot add new capabilities (e.g. adding a Thruster to an unpowered object) or remove existing capabilities.
4. **Missing Document Regime Context & Regime-Specific Properties**:
   - `WorldDocumentAuthoringSchema` supports `regime` (`macroscopic.mechanics`, `electromagnetism`, `chemistry.molecular`, `quantum.mechanics`, `relativity`), but `EntityInspector.tsx` ignores regime metadata and regime-specific fields.
5. **Non-Atomic Patch Application (Bypassing Document Zod Validation)**:
   - Current `handleMassChange` / `handleFrictionChange` functions in `EntityInspector.tsx` perform basic local JS checks and dispatch `{ type: 'entity.update', entityId, patch: { capabilities } }`.
   - `WorldRuntime.dispatchCommand` validates `WorldCommandSchema` (which only checks that `patch` is a record), then `WorldRuntime.handleTransaction` performs `Object.assign(entity, patch)`.
   - **Critical Vulnerability**: The resulting entity/document is never validated against `EntityDefinitionSchema`, `validateSemanticCompatibility`, or `normalizeWorldDocument` prior to mutating state. If an invalid patch is applied, `WorldRuntime.document` becomes corrupted.

---

## 2. Design of Enhanced `EntityInspector.tsx`

### 2.1 UI Layout & Component Architecture

```
+-------------------------------------------------------------+
| Entity Inspector                                [Select Entity v] |
+-------------------------------------------------------------+
| Active Entity: Space Probe (ID: entity-1)                    |
| Name Input: [ Space Probe ]    Regime: [ macroscopic.mechanics v] |
+-------------------------------------------------------------+
| v Root Transform                                            |
|   Position (m): [ X: 0.00 ] [ Y: 1.00 ] [ Z: 0.00 ]          |
|   Rotation (deg): [ Pitch: 0 ] [ Yaw: 0 ] [ Roll: 0 ]        |
|     Quaternion: [0.000, 0.000, 0.000, 1.000] (Normalized)    |
|   Scale: [ X: 1.00 ] [ Y: 1.00 ] [ Z: 1.00 ]                 |
+-------------------------------------------------------------+
| v Capabilities                                              |
|   +-------------------------------------------------------+ |
|   | RigidBody (physics.rigidBody)                     [x] | |
|   |   Static Object: [ ]                                  | |
|   |   Mass (kg): [ 2.50 ]                                 | |
|   +-------------------------------------------------------+ |
|   | Collider (physics.collider)                       [x] | |
|   |   Shape: [ box v ] Size (m): [ 1.0, 1.0, 1.0 ]         | |
|   |   Friction: [ 0.40 ]  Restitution: [ 0.20 ]           | |
|   +-------------------------------------------------------+ |
|   | Thruster (physics.thruster)                       [x] | |
|   |   Force (N): [ 50.0 ] Mode: [ continuous v ]          | |
|   |   Direction Vector: [ X: 0.0 ] [ Y: 0.0 ] [ Z: 1.0 ]  | |
|   +-------------------------------------------------------+ |
|   | Spring (physics.spring)                           [x] | |
|   |   Target Entity: [ entity-2 (Anchor Base) v ]         | |
|   |   Stiffness (N/m): [ 150.0 ] Damping: [ 5.0 ]          | |
|   |   Rest Length (m): [ 2.00 ]                           | |
|   +-------------------------------------------------------+ |
|   [ + Add Capability v ]                                    |
+-------------------------------------------------------------+
| [ Inline Validation Error Badges displayed per field ]       |
+-------------------------------------------------------------+
```

### 2.2 Key UI Features & Responsibilities
1. **Entity Selector Bar**:
   - Header dropdown listing all entities in `runtime.document.entities`.
   - Allows instant switching of inspected entity.
   - Fully synced with `useAppStore.selectedEntityId`.
2. **Name & Regime Control**:
   - Entity name edit box (updates `entity.name`).
   - World regime dropdown (`macroscopic.mechanics`, `electromagnetism`, etc.) updating `runtime.document.regime`.
3. **Transform Editor with Quaternion Normalization**:
   - **Position**: `[x, y, z]` number inputs.
   - **Rotation**: Euler angle inputs (X, Y, Z degrees) converted to Quaternion `[qx, qy, qz, qw]`.
   - Normalization enforcement: `qx^2 + qy^2 + qz^2 + qw^2 = 1.0`.
   - Direct Quaternion display (read-only or raw edit) ensuring no ambiguous rotation representation.
   - **Scale**: `[sx, sy, sz]` number inputs.
4. **Capability Section Editors**:
   - **RigidBody**: `isStatic` toggle, `massKg` input (> 0 for dynamic objects).
   - **Collider**: `shape.type` select, `sizeMeters` / `radiusMeters`, `friction` (>= 0), `restitution` (0.0 to 1.0).
   - **Thruster**: `forceMagnitudeN` (>= 0), `direction` vector `[dx, dy, dz]` (non-zero), `mode` (`continuous` | `impulse`).
   - **Spring**: `targetEntityId` select (filtered to omit self ID), `stiffness` (> 0), `damping` (>= 0), `restLengthMeters` (>= 0).
   - **Visual Mesh**: Shape select, dimensions, color hex input.
   - **Surface Friction Map**: `defaultFriction`, `resolution`.
5. **Dynamic Capability Management (Add/Remove)**:
   - "Add Capability" dropdown allowing users to append a new capability default object.
   - Delete capability button `[x]` to remove a capability card from the entity.

---

## 3. Atomic Zod Document Transactions Architecture

### 3.1 Immutable Validation & Transaction Flow

```
User Form Input / Edit Event
          │
          ▼
   1. Clone Current Document (`structuredClone(runtime.document)`)
          │
          ▼
   2. Apply Proposed Patch to Cloned Entity / Document
          │
          ▼
   3. Zod Structural Validation
      - `EntityDefinitionSchema.safeParse(candidateEntity)`
      - `WorldDocumentAuthoringSchema.safeParse(candidateDoc)`
          │
          ├── [Invalid] ──► Reject Edit -> Set Local Error State -> No Runtime Side Effects
          │
          ▼
   4. Semantic Compatibility Checks (`validateSemanticCompatibility(candidateDoc)`)
      - Spring targetEntityId exists in document
      - Collider entity has RigidBody capability
      - Dynamic RigidBody massKg > 0
          │
          ├── [Invalid] ──► Reject Edit -> Set Local Error State -> No Runtime Side Effects
          │
          ▼
   5. Document Normalization (`normalizeWorldDocument(candidateDoc)`)
      - Euler angles converted to normalized Quaternions `[x,y,z,w]`
      - Deterministic object key sorting
          │
          ▼
   6. Commit Command to WorldRuntime
      - Dispatch `entity.update` with canonical normalized patch
      - `WorldRuntime` updates `this.document`, reconciles `PhysicsAdapter`
      - CommandBus records transaction for Undo/Redo
```

### 3.2 Transaction Helper Contract (`AtomicEntityTransaction`)

We define a dedicated atomic transaction handler for entity updates:

```typescript
export interface AtomicUpdateResult {
  success: boolean;
  errors?: string[];
  normalizedPatch?: Record<string, unknown>;
}

export function validateAndExecuteEntityUpdate(
  runtime: WorldRuntime,
  entityId: string,
  proposedPatch: Record<string, unknown>
): AtomicUpdateResult {
  try {
    // 1. Deep clone current document
    const candidateDoc: ValidatedWorldDocument = structuredClone(runtime.document);
    const candidateEntity = candidateDoc.entities[entityId];

    if (!candidateEntity) {
      return { success: false, errors: [`Entity ${entityId} not found`] };
    }

    // 2. Apply proposed patch
    Object.assign(candidateEntity, proposedPatch);

    // 3. Structural Zod Validation
    const zodResult = EntityDefinitionSchema.safeParse(candidateEntity);
    if (!zodResult.success) {
      const errors = zodResult.error.issues.map(i => `${i.path.join('.')}: ${i.message}`);
      return { success: false, errors };
    }

    const docResult = WorldDocumentAuthoringSchema.safeParse(candidateDoc);
    if (!docResult.success) {
      const errors = docResult.error.issues.map(i => `${i.path.join('.')}: ${i.message}`);
      return { success: false, errors };
    }

    // 4. Semantic Validation
    validateSemanticCompatibility(candidateDoc);

    // 5. Normalization (Quaternion conversion & deterministic shape)
    const normalized = normalizeWorldDocument(candidateDoc);

    // Extract the normalized entity patch
    const normalizedEntity = normalized.document.entities[entityId];

    // 6. Atomic Dispatch
    runtime.dispatchCommand({
      type: 'entity.update',
      entityId,
      patch: structuredClone(normalizedEntity)
    });

    return { success: true, normalizedPatch: normalizedEntity };
  } catch (err: any) {
    return { success: false, errors: [err.message || String(err)] };
  }
}
```

---

## 4. Component Architecture & State Flow

### 4.1 Data & Event Flow
1. **Selection Sync**:
   - `useAppStore` holds `selectedEntityId`.
   - Hierarchy dropdown in `EntityInspector` updates `setSelectedEntityId`.
   - Scene mesh click in `WorldRenderer` calls `setSelectedEntityId(entity.id)`.
2. **Form Synchronization**:
   - `EntityInspector` maintains local draft state initialized from `runtime.document.entities[selectedEntityId]`.
   - `useEffect` listens to `runtime.commands.subscribe()`, automatically refreshing local form state on Undo/Redo or external AI command dispatch.
3. **Validation & Field Feedback**:
   - Local input changes run `validateAndExecuteEntityUpdate`.
   - If `success === true`, `errors` map is cleared.
   - If `success === false`, `errors` map is populated with field-specific Zod messages, displaying high-visibility inline error badges and preventing document mutation.

---

## 5. Testing Strategy & Verifiable Contracts

### 5.1 Unit Tests (`src/components/EntityInspector.test.tsx`)
- **Entity Selection & Hierarchy**:
  - Test selecting entities via dropdown.
  - Test placeholder rendering when `selectedEntityId` is null.
- **Transform Editing & Quaternion Normalization**:
  - Test editing position `[x, y, z]`.
  - Test editing Euler rotation angles, verifying conversion to a normalized Quaternion `[qx, qy, qz, qw]` with magnitude ~ 1.0.
  - Test editing scale `[sx, sy, sz]`.
- **Capability Editors (Thruster, Spring, RigidBody, Collider)**:
  - Test editing mass, static toggle, friction, restitution, thruster force, spring stiffness, spring target.
- **Capability Add / Remove**:
  - Test adding a new Thruster capability to an entity.
  - Test removing a capability card.
- **Inline Zod Error Handling**:
  - Test entering invalid mass (-5) -> displays "Mass must be positive" error badge, dispatch blocked.
  - Test entering zero spring stiffness (0) -> displays "Stiffness must be positive" error badge, dispatch blocked.
  - Test spring targeting self -> displays error badge, dispatch blocked.
- **Undo/Redo State Sync**:
  - Test form input auto-syncing when `runtime.commands.undo()` is triggered.

### 5.2 Contract & Transaction Tests (`src/core/document/schema.m3_contract.test.ts`)
- **Atomic Rollback Contract**:
  - Test that attempting an invalid patch does NOT leave partial changes on `runtime.document`.
- **Quaternion Normalization Parity**:
  - Test that all rotation updates pass `QuaternionSchema` validation (`magnitude > 1e-8`).
- **Semantic Compatibility Contract**:
  - Test spring target entity validation against document entities.
