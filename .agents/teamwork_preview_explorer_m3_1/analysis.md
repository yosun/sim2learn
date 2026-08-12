# Architectural Analysis & Design: Universal Capabilities & Physics Solvers (Milestone 3 / R3)

## 1. Executive Summary & Codebase Investigation

This document provides the complete architectural design and code specification for **Milestone 3 (R3: Universal Capabilities & Physics Solvers)** of the Learn Magically Physics Engine platform.

### Key Discoveries & Root-Cause Findings
1. **Solver Precision Test Failures (0-Mass Rigid Bodies)**:
   - **Observation**: Running `vitest run` on `src/adapters/physics/SolverPrecision.test.ts` reveals 8 test failures where calculated velocities remained `+0`.
   - **Root Cause**: `createBody` in `RapierPhysicsAdapter.ts` creates dynamic bodies using `RigidBodyDesc.dynamic()`, but fails to pass `rbCap.massKg` to the Rapier rigid body when colliders are absent (or when default density is uncomputed). In Rapier3D, dynamic bodies without colliders or explicit mass have 0 mass matrix, causing `addForceAtPoint()` and `applyImpulseAtPoint()` to result in zero acceleration.
   - **Solution**: In `RapierPhysicsAdapter.createBody()`, explicitly invoke `body.setAdditionalMass(rbCap.massKg, true)` when `rbCap.massKg` is defined (> 0).

2. **Exhaustiveness (`assertNever`) Violation in `WorldRenderer.tsx`**:
   - **Observation**: `WorldRenderer.tsx` (lines 167–181) includes a `switch (cap.type)` statement with `assertNever(cap)` in `default:`.
   - **Gap**: `physics.thruster` and `physics.spring` were missing from the switch statement. If an entity with a thruster or spring capability is rendered, TypeScript's `assertNever` check triggers a compile-time or runtime exception.
   - **Solution**: Add `case "physics.thruster": case "physics.spring": break;` to `WorldRenderer.tsx`.

3. **Pipeline Normalization & Semantic Validation Gaps**:
   - **Observation**: `pipeline.ts` (lines 100–113) normalizes Euler rotations to Quaternions for `visual.mesh`, `physics.collider`, and `physics.rigidBody`, but ignores `physics.thruster` and `physics.spring`.
   - **Solution**: Update `normalizeWorldDocument()` in `pipeline.ts` to convert `localTransform.rotation` from Euler to Quaternion for all capability types.
   - **Semantic Validation**: Update `validateSemanticCompatibility()` in `pipeline.ts` to verify that `physics.spring.targetEntityId` points to an existing entity in `doc.entities`.

---

## 2. Canonical Zod Schemas

All schemas adhere strictly to **Architectural Invariant 6** (single canonical Zod schema, runtime TS types inferred via `z.infer`, no handwritten interfaces).

### 2.1 Multi-Regime Metadata Schema (`RegimeSchema`)
In `src/core/document/schema.ts`:
```ts
export const RegimeSchema = z.enum([
  "macroscopic.mechanics",
  "electromagnetism",
  "chemistry.molecular",
  "quantum.mechanics",
  "relativity"
]);
export type Regime = z.infer<typeof RegimeSchema>;
```

### 2.2 `physics.thruster` Schema (`ThrusterCapabilitySchema`)
```ts
export const ThrusterCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.thruster"),
  forceMagnitudeN: z.number().min(0, "Force magnitude must be non-negative"),
  direction: Vector3Schema.refine(
    ([x, y, z]) => Math.sqrt(x * x + y * y + z * z) > 1e-8,
    "Direction vector must be non-zero"
  ),
  active: z.boolean().default(true),
  mode: z.enum(["continuous", "impulse"]).default("continuous"),
  controlMode: z.enum(["toggle", "hold"]).default("hold"),
  activationKey: z.string().optional(),
  localTransform: TransformSchema.optional()
});
export type ThrusterCapability = z.infer<typeof ThrusterCapabilitySchema>;
```

### 2.3 `physics.spring` Schema (`SpringCapabilitySchema`)
```ts
export const SpringCapabilitySchema = z.object({
  id: z.string(),
  type: z.literal("physics.spring"),
  targetEntityId: z.string().optional(),
  targetPoint: Vector3Schema.optional(),
  stiffness: z.number().gt(0, "Stiffness must be positive"),
  damping: z.number().min(0, "Damping must be non-negative"),
  restLengthMeters: z.number().min(0, "Rest length must be non-negative"),
  connectedAnchorPoint: Vector3Schema.optional(),
  targetAnchorPoint: Vector3Schema.optional(),
  localTransform: TransformSchema.optional()
}).refine(
  (data) => data.targetEntityId !== undefined || data.targetPoint !== undefined,
  "Spring capability must specify either targetEntityId or targetPoint"
);
export type SpringCapability = z.infer<typeof SpringCapabilitySchema>;
```

---

## 3. Physics Solvers & Mathematical Formulations

### 3.1 Hooke's Law Spring Force Solver Formulation
For a spring capability attached to Entity $A$ targeting Entity $B$ (or target point):

1. **Local & World Anchor Calculation**:
   - Entity $A$ root position $\mathbf{p}_A$, rotation quaternion $\mathbf{q}_A$.
   - Local anchor offset $\mathbf{a}_A = \text{spring.connectedAnchorPoint} \parallel \text{spring.localTransform.position} \parallel [0,0,0]$.
   - World anchor $A$: $\mathbf{P}_A = \mathbf{p}_A + \mathbf{R}(\mathbf{q}_A) \cdot \mathbf{a}_A$.
   - Target position $\mathbf{P}_B$:
     - If `targetEntityId` $B$ exists: Entity $B$ root position $\mathbf{p}_B$, rotation $\mathbf{q}_B$, target anchor offset $\mathbf{a}_B = \text{spring.targetAnchorPoint} \parallel [0,0,0]$. World anchor $B$: $\mathbf{P}_B = \mathbf{p}_B + \mathbf{R}(\mathbf{q}_B) \cdot \mathbf{a}_B$.
     - If `targetPoint` exists: $\mathbf{P}_B = \text{spring.targetPoint}$.

2. **Displacement & Unit Vector**:
   - Vector $\mathbf{d} = \mathbf{P}_B - \mathbf{P}_A$.
   - Distance $L = \|\mathbf{d}\| = \sqrt{d_x^2 + d_y^2 + d_z^2}$.
   - If $L < 10^{-8}$, skip force calculation to prevent zero-division instability.
   - Unit direction vector from $A$ to $B$: $\hat{\mathbf{d}} = \frac{\mathbf{d}}{L}$.

3. **Viscous Damping & Relative Velocity**:
   - Linear velocity of $A$: $\mathbf{v}_A = \text{bodyA.linvel()}$.
   - Linear velocity of $B$: $\mathbf{v}_B = \text{bodyB.linvel()}$ (or $[0,0,0]$ if static target point).
   - Relative velocity vector: $\mathbf{v}_{\text{rel}} = \mathbf{v}_B - \mathbf{v}_A$.
   - Relative velocity along spring line-of-action: $v_{\text{rel},\parallel} = \mathbf{v}_{\text{rel}} \cdot \hat{\mathbf{d}}$.

4. **Force Magnitude & Direction**:
   - Spring stretch/compression displacement: $\Delta L = L - L_0$ (where $L_0 = \text{restLengthMeters}$).
   - Total force magnitude:
     $$F_{\text{total}} = k \cdot (L - L_0) + c \cdot (\mathbf{v}_{\text{rel}} \cdot \hat{\mathbf{d}})$$
   - Force vector on Body $A$: $\mathbf{F}_A = F_{\text{total}} \cdot \hat{\mathbf{d}}$.
   - Force vector on Body $B$: $\mathbf{F}_B = -\mathbf{F}_A$ (Newton's Third Law).

5. **Force Application in Physics Engine**:
   - If Body $A$ is non-fixed: `bodyA.addForceAtPoint(F_A, P_A, true)`
   - If Body $B$ exists and is non-fixed: `bodyB.addForceAtPoint(F_B, P_B, true)`

---

### 3.2 Thruster Force Solver Formulation

1. **Active Check**:
   - If `thruster.active === false`, skip force calculation.

2. **Direction Transformation**:
   - Local direction vector normalized: $\hat{\mathbf{u}}_{\text{local}} = \frac{\mathbf{direction}}{\|\mathbf{direction}\|}$.
   - Local rotation quaternion $\mathbf{q}_{\text{local}}$ from `localTransform.rotation`.
   - Direction with local orientation: $\hat{\mathbf{u}}_{\text{thruster}} = \mathbf{R}(\mathbf{q}_{\text{local}}) \cdot \hat{\mathbf{u}}_{\text{local}}$.
   - World rotation quaternion $\mathbf{q}_{\text{body}} = \text{body.rotation()}$.
   - World thrust vector: $\hat{\mathbf{u}}_{\text{world}} = \mathbf{R}(\mathbf{q}_{\text{body}}) \cdot \hat{\mathbf{u}}_{\text{thruster}}$.
   - World force vector: $\mathbf{F}_{\text{world}} = F_{\text{mag}} \cdot \hat{\mathbf{u}}_{\text{world}}$.

3. **World Anchor Calculation**:
   - Local anchor offset $\mathbf{a}_{\text{local}} = \text{thruster.localTransform.position} \parallel [0,0,0]$.
   - World anchor point: $\mathbf{P}_{\text{world}} = \mathbf{p}_{\text{body}} + \mathbf{R}(\mathbf{q}_{\text{body}}) \cdot \mathbf{a}_{\text{local}}$.

4. **Execution Mode**:
   - **Continuous Mode**:
     $$\text{body.addForceAtPoint}(\mathbf{F}_{\text{world}}, \mathbf{P}_{\text{world}}, \text{true})$$
   - **Impulse Mode**:
     $$\mathbf{J}_{\text{world}} = \mathbf{F}_{\text{world}} \cdot \Delta t$$
     $$\text{body.applyImpulseAtPoint}(\mathbf{J}_{\text{world}}, \mathbf{P}_{\text{world}}, \text{true})$$

---

## 4. Exact Proposed Code Modifications

### 4.1 `src/adapters/physics/RapierPhysicsAdapter.ts`
```ts
// In createBody(): Set mass when rigid body is dynamic
private createBody(entityId: string, rootTransform: any, rbCap: RigidBodyCapability, collCap?: ColliderCapability) {
  const bodyDesc = rbCap.isStatic 
    ? this.RAPIER.RigidBodyDesc.fixed() 
    : this.RAPIER.RigidBodyDesc.dynamic();

  if (rootTransform?.position) {
    bodyDesc.setTranslation(rootTransform.position[0], rootTransform.position[1], rootTransform.position[2]);
  }

  if (rootTransform?.rotation && rootTransform.rotation.type === "quaternion") {
    const q = rootTransform.rotation.value;
    bodyDesc.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
  }

  const body = this.world.createRigidBody(bodyDesc);
  
  // FIX: Apply mass to dynamic body when massKg is specified
  if (!rbCap.isStatic && rbCap.massKg !== undefined && rbCap.massKg > 0) {
    body.setAdditionalMass(rbCap.massKg, true);
  }

  this.bodies.set(entityId, body);
  ...
}

// In step(): Thruster and Spring logic handling active state and connected anchors
public step(deltaSeconds: number): void {
  if (!this.world) return;

  if (this.document && this.document.entities) {
    for (const [entityId, entity] of Object.entries(this.document.entities)) {
      if (!entity.capabilities) continue;
      const body = this.bodies.get(entityId);

      for (const cap of entity.capabilities) {
        if (cap.type === "physics.thruster" && body && !body.isFixed()) {
          const thruster = cap as ThrusterCapability;
          if (thruster.active === false) continue; // Skip inactive thrusters
          
          const F_mag = thruster.forceMagnitudeN;
          if (F_mag <= 0) continue;

          const [dx, dy, dz] = thruster.direction;
          const len = Math.hypot(dx, dy, dz);
          if (len < 1e-8) continue;

          const dirLocal: [number, number, number] = [dx / len, dy / len, dz / len];
          const localQuat = getQuaternionFromRotation(thruster.localTransform?.rotation);
          const dirWithLocal = rotateVectorByQuaternion(dirLocal, localQuat);

          const bodyRot = body.rotation();
          const dirWorld = rotateVectorByQuaternion(dirWithLocal, bodyRot);

          const forceWorld = {
            x: dirWorld[0] * F_mag,
            y: dirWorld[1] * F_mag,
            z: dirWorld[2] * F_mag
          };

          const pos = body.translation();
          let pointWorld = { x: pos.x, y: pos.y, z: pos.z };

          if (thruster.localTransform?.position) {
            const localPos = thruster.localTransform.position;
            const offsetWorld = rotateVectorByQuaternion(localPos, bodyRot);
            pointWorld = {
              x: pos.x + offsetWorld[0],
              y: pos.y + offsetWorld[1],
              z: pos.z + offsetWorld[2]
            };
          }

          if (thruster.mode === "impulse") {
            const dt = deltaSeconds > 0 ? deltaSeconds : 1 / 60;
            const impulseWorld = {
              x: forceWorld.x * dt,
              y: forceWorld.y * dt,
              z: forceWorld.z * dt
            };
            body.applyImpulseAtPoint(impulseWorld, pointWorld, true);
          } else {
            body.addForceAtPoint(forceWorld, pointWorld, true);
          }
        } else if (cap.type === "physics.spring" && body) {
          const spring = cap as SpringCapability;
          const targetId = spring.targetEntityId;
          const bodyA = body;
          
          let pB = { x: 0, y: 0, z: 0 };
          let bodyB: RAPIER.RigidBody | undefined;

          if (targetId) {
            if (targetId === entityId) continue;
            bodyB = this.bodies.get(targetId);
            if (!bodyB) continue;

            const posB = bodyB.translation();
            pB = { x: posB.x, y: posB.y, z: posB.z };
            if (spring.targetAnchorPoint) {
              const offsetWorldB = rotateVectorByQuaternion(spring.targetAnchorPoint, bodyB.rotation());
              pB = { x: posB.x + offsetWorldB[0], y: posB.y + offsetWorldB[1], z: posB.z + offsetWorldB[2] };
            }
          } else if (spring.targetPoint) {
            pB = { x: spring.targetPoint[0], y: spring.targetPoint[1], z: spring.targetPoint[2] };
          } else {
            continue;
          }

          const posA = bodyA.translation();
          let pA = { x: posA.x, y: posA.y, z: posA.z };
          const anchorA = spring.connectedAnchorPoint || spring.localTransform?.position;
          if (anchorA) {
            const offsetWorldA = rotateVectorByQuaternion(anchorA, bodyA.rotation());
            pA = { x: posA.x + offsetWorldA[0], y: posA.y + offsetWorldA[1], z: posA.z + offsetWorldA[2] };
          }

          const dx = pB.x - pA.x;
          const dy = pB.y - pA.y;
          const dz = pB.z - pA.z;

          const L = Math.hypot(dx, dy, dz);
          if (L < 1e-8) continue;

          const dHat = [dx / L, dy / L, dz / L];

          const velA = bodyA.linvel();
          const velB = bodyB ? bodyB.linvel() : { x: 0, y: 0, z: 0 };
          const vRel = [velB.x - velA.x, velB.y - velA.y, velB.z - velA.z];

          const vRelDotD = vRel[0] * dHat[0] + vRel[1] * dHat[1] + vRel[2] * dHat[2];

          const deltaL = L - spring.restLengthMeters;
          const fTotalMag = spring.stiffness * deltaL + spring.damping * vRelDotD;

          const forceA = {
            x: fTotalMag * dHat[0],
            y: fTotalMag * dHat[1],
            z: fTotalMag * dHat[2]
          };

          const forceB = {
            x: -forceA.x,
            y: -forceA.y,
            z: -forceA.z
          };

          if (!bodyA.isFixed()) {
            bodyA.addForceAtPoint(forceA, pA, true);
          }
          if (bodyB && !bodyB.isFixed()) {
            bodyB.addForceAtPoint(forceB, pB, true);
          }
        }
      }
    }
  }

  this.world.step();
}
```

### 4.2 `src/adapters/rendering/WorldRenderer.tsx`
```ts
// Update switch statement in SemanticEntityView to handle thruster & spring capabilities cleanly
switch (cap.type) {
  case "physics.rigidBody":
  case "physics.collider":
  case "physics.thruster":
  case "physics.spring":
  case "hasSurface":
  case "hasVelocity":
  case "hasPosition":
  case "supportsCollision":
  case "movable":
  case "hasMass":
  case "paintableFriction":
    break;
  default:
    assertNever(cap);
}
```

### 4.3 `src/core/document/pipeline.ts`
```ts
// In normalizeWorldDocument(): include physics.thruster and physics.spring in Euler conversion
if (entity.capabilities) {
  for (const cap of entity.capabilities) {
    if (
      (cap.type === "visual.mesh" ||
       cap.type === "physics.collider" ||
       cap.type === "physics.rigidBody" ||
       cap.type === "physics.thruster" ||
       cap.type === "physics.spring") &&
      cap.localTransform?.rotation?.type === "euler"
    ) {
      const euler = cap.localTransform.rotation;
      const q = eulerToQuaternionXYZ(euler.value[0], euler.value[1], euler.value[2]);

      notices.push({
        path: `entities.${entityId}.capabilities.${cap.id}.localTransform.rotation`,
        operation: "euler-to-quaternion",
        source: euler,
        result: { type: "quaternion", value: q }
      });

      cap.localTransform.rotation = { type: "quaternion", value: q };
    }
  }
}
```

---

## 5. Verification Plan

1. **Schema Contract Tests**: Run `npx vitest run src/core/document/schema.m3_contract.test.ts` to confirm validation of `physics.thruster`, `physics.spring`, and `RegimeSchema`.
2. **Solver Precision Tests**: Run `npx vitest run src/adapters/physics/SolverPrecision.test.ts` to confirm that all 8 spring & thruster force precision tests pass with 100% precision.
3. **UI & Inspector Tests**: Run `npx vitest run src/components/EntityInspector.test.tsx`.
4. **Full Test Suite**: Run `npx vitest run` to verify zero regressions across all 17 test files.
