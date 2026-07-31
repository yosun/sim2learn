# Capability Contracts

Capabilities define meaning, not specific implementation details. Each capability is a contract that adapters must fulfill exactly.

## Strict Typing and Exhaustiveness
Adapters must check capabilities using exhaustive switch statements over Zod discriminated unions.
Any unrecognized capability must trigger an `assertNever` exception or a designated fallback error path (never a silent ignore).

## Adapter Projection Contracts

1. **visual.mesh**
   - Must produce a renderable Three.js Object3D.
   - Must respond to transforms synchronized from physics (if dynamic).

2. **physics.rigidBody**
   - Must create a valid Rapier rigid body.
   - Must explicitly fail if properties like `mass` are nonsensical for dynamic bodies.

3. **physics.collider**
   - Must create a valid Rapier collider.
   - Physical dimensions MUST exactly match the canonical `sizeMeters` or `radiusMeters`.

## No Silent Physics Defaults
Do not provide unstated defaults for meaningful physics:
- Body Type
- Mass
- Collider dimensions
- Gravity
- Units
If a user fails to supply them, it is a validation error. Defaults are only acceptable for non-critical aesthetic elements (e.g., visual roughness).

## Diagnostics
Every entity capability should map cleanly to a projected object in an adapter. The runtime should be able to report parity:
- *Authored but not rendered*
- *Rendered without authored entity*
- *Authored without physics projection*
