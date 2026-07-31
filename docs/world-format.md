# World Format

The world document format is fundamentally a serialized representation of a semantic state.

## Stages of a Document

1. **Authoring / Raw Document (`.world.json`)**
   - Contains human-authored state.
   - May use Euler rotations, un-expanded defaults, or human-readable dimensions.
   - Preserved separately from Canonical JSON.

2. **Canonical Document**
   - The result of strict normalization.
   - Rotations are Quaternions (`[x,y,z,w]`).
   - All defaults explicitly expanded.
   - Deterministic object ordering.
   - Adapters MUST only consume Canonical Documents.

## Schema Versioning and Migrations
Every document must specify a schema version (e.g., `schemaVersion: "0.2.0"`).
Deprecated fields must be handled via explicit migration paths, or the document fails loading.

## Stable Entity Maps
Entities are stored in a map, keyed by their canonical ID, ensuring stable O(1) lookups and deterministic updates:
```json
{
  "entities": {
    "ramp-1": { "id": "ramp-1", "name": "Incline Ramp", ... }
  }
}
```

## Transforms
The entity contains a root shared `transform`:
```json
"transform": {
  "position": [0, 0, 0],
  "rotation": { "type": "quaternion", "value": [0, 0, 0, 1] },
  "scale": [1, 1, 1]
}
```
Capabilities may contain a `localTransform` to express an intentional offset from the entity's root origin.

## Capability Naming & Shape
Capabilities use strict, nested shapes. Engine-specific terminology (e.g., `rapierColliderDesc`) is forbidden.
```json
{
  "id": "ramp-collider",
  "type": "physics.collider",
  "shape": { "type": "box", "sizeMeters": [10, 0.5, 3] }
}
```
