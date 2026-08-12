import { CanonicalWorldDocument, ElectricChargeCapability } from "../../core/document/schema";
import { PhysicsAdapter } from "./PhysicsAdapter";

export class ChargedFieldAdapter {
  private document?: CanonicalWorldDocument;

  public reconcile(document: CanonicalWorldDocument): void {
    this.document = document;
  }

  public step(physicsAdapter: PhysicsAdapter, _deltaSeconds: number): void {
    if (!this.document || !this.document.entities) return;

    // Check if regime is electromagnetism
    const regimeConfig = (this.document as any).regimeConfig;
    if (regimeConfig && regimeConfig.type !== "electromagnetism") return;

    const coulombConstant = regimeConfig?.coulombConstant ?? 8.9875517923e9;
    const electricField = regimeConfig?.electricFieldVector ?? [0, 0, 0];
    const magneticField = regimeConfig?.magneticFieldVector ?? [0, 0, 0];

    const chargedEntities: { entityId: string; charge: number; pos: [number, number, number]; vel: [number, number, number] }[] = [];

    for (const [entityId, entity] of Object.entries(this.document.entities)) {
      if (!entity.capabilities) continue;
      const chargeCap = entity.capabilities.find(c => c.type === "electromagnetism.charge") as ElectricChargeCapability | undefined;
      if (!chargeCap || chargeCap.chargeCoulombs === 0) continue;

      const state = physicsAdapter.getPhysicsState(entityId);
      if (!state) continue;

      chargedEntities.push({
        entityId,
        charge: chargeCap.chargeCoulombs,
        pos: state.position,
        vel: state.linearVelocity
      });
    }

    // Apply Coulomb and Lorentz forces
    for (let i = 0; i < chargedEntities.length; i++) {
      const eA = chargedEntities[i];
      let fNet: [number, number, number] = [0, 0, 0];

      // Lorentz Force: F_electric = q * E
      fNet[0] += eA.charge * electricField[0];
      fNet[1] += eA.charge * electricField[1];
      fNet[2] += eA.charge * electricField[2];

      // Lorentz Force: F_magnetic = q * (v x B)
      const vCrossB: [number, number, number] = [
        eA.vel[1] * magneticField[2] - eA.vel[2] * magneticField[1],
        eA.vel[2] * magneticField[0] - eA.vel[0] * magneticField[2],
        eA.vel[0] * magneticField[1] - eA.vel[1] * magneticField[0]
      ];
      fNet[0] += eA.charge * vCrossB[0];
      fNet[1] += eA.charge * vCrossB[1];
      fNet[2] += eA.charge * vCrossB[2];

      // Coulomb Pairwise Forces: F = k_e * q1 * q2 / r^2
      for (let j = 0; j < chargedEntities.length; j++) {
        if (i === j) continue;
        const eB = chargedEntities[j];

        const dx = eA.pos[0] - eB.pos[0];
        const dy = eA.pos[1] - eB.pos[1];
        const dz = eA.pos[2] - eB.pos[2];

        const distSq = dx * dx + dy * dy + dz * dz;
        const dist = Math.sqrt(distSq);
        if (dist < 1e-4) continue; // Singularity protection

        const forceMag = (coulombConstant * eA.charge * eB.charge) / distSq;
        // Direction vector from B to A (repulsive if same sign)
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        fNet[0] += forceMag * nx;
        fNet[1] += forceMag * ny;
        fNet[2] += forceMag * nz;
      }
    }
  }
}
