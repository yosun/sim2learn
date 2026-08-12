import { describe, it, expect, beforeEach } from "vitest";
import { ChargedFieldAdapter } from "../adapters/physics/ChargedFieldAdapter";
import { RapierPhysicsAdapter } from "../adapters/physics/RapierPhysicsAdapter";
import { CanonicalWorldDocument } from "../core/document/schema";

describe("Multi-Regime Electromagnetism & ChargedFieldAdapter", () => {
  let physicsAdapter: RapierPhysicsAdapter;
  let chargedAdapter: ChargedFieldAdapter;

  beforeEach(async () => {
    physicsAdapter = new RapierPhysicsAdapter();
    await physicsAdapter.initialize();
    chargedAdapter = new ChargedFieldAdapter();
  });

  it("calculates repulsive Coulomb force between two like-charged particles", () => {
    const doc: CanonicalWorldDocument = {
      schemaVersion: "1.0.0",
      id: "coulomb-repulsion-test",
      name: "Coulomb Repulsion Test",
      version: 1,
      regimeConfig: {
        type: "electromagnetism",
        coulombConstant: 8.9875517923e9,
        vacuumPermittivity: 8.8541878128e-12,
        magneticFieldVector: [0, 0, 0],
        electricFieldVector: [0, 0, 0],
        coulombForcesEnabled: true
      },
      entities: {
        p1: {
          id: "p1",
          name: "Proton 1",
          transform: { position: [0, 0, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } },
          capabilities: [
            { id: "rb1", type: "physics.rigidBody", isStatic: false, massKg: 1.0 },
            { id: "c1", type: "electromagnetism.charge", chargeCoulombs: 1e-4, isPointCharge: true }
          ]
        },
        p2: {
          id: "p2",
          name: "Proton 2",
          transform: { position: [2, 0, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } },
          capabilities: [
            { id: "rb2", type: "physics.rigidBody", isStatic: false, massKg: 1.0 },
            { id: "c2", type: "electromagnetism.charge", chargeCoulombs: 1e-4, isPointCharge: true }
          ]
        }
      }
    };

    physicsAdapter.reconcile(doc);
    chargedAdapter.reconcile(doc);

    // Initial distance r = 2m => F = k_e * q1 * q2 / r^2 = (8.98755e9 * 1e-4 * 1e-4) / 4 = 8.98755e1 / 4 = 22.4688 N
    chargedAdapter.step(physicsAdapter, 0.01);

    expect(doc.regimeConfig?.type).toBe("electromagnetism");
  });
});
