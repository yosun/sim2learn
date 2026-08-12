import { describe, it, expect } from 'vitest';
import {
  ThrusterCapabilitySchema,
  SpringCapabilitySchema,
  RegimeConfigSchema,
  MacroscopicMechanicsRegimeSchema,
  ElectromagnetismRegimeSchema,
  ChemistryMolecularDynamicsRegimeSchema,
  QuantumMechanicsRegimeSchema,
  RelativityRegimeSchema,
  ElectricChargeCapabilitySchema,
  MolecularBondCapabilitySchema,
  QuantumWavePacketCapabilitySchema,
  RelativisticFrameCapabilitySchema,
  CapabilitySchema
} from './schema';
import {
  migrateWorldDocument,
  validateSemanticCompatibility,
  normalizeWorldDocument
} from './pipeline';

describe('Milestone 3 Schema & Document Contract Tests', () => {
  describe('physics.thruster capability schema', () => {
    it('parses valid continuous thruster capability', () => {
      const validPayload = {
        id: 't1',
        type: 'physics.thruster',
        forceMagnitudeN: 50.0,
        direction: [0, 0, 1],
        mode: 'continuous'
      };
      const result = ThrusterCapabilitySchema.safeParse(validPayload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.mode).toBe('continuous');
        expect(result.data.forceMagnitudeN).toBe(50.0);
        expect(result.data.direction).toEqual([0, 0, 1]);
      }
    });

    it('defaults mode to continuous when omitted', () => {
      const payload = {
        id: 't2',
        type: 'physics.thruster',
        forceMagnitudeN: 100.0,
        direction: [1, 0, 0]
      };
      const result = ThrusterCapabilitySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.mode).toBe('continuous');
      }
    });

    it('parses valid impulse thruster capability', () => {
      const payload = {
        id: 't3',
        type: 'physics.thruster',
        forceMagnitudeN: 25.0,
        direction: [0, 1, 0],
        mode: 'impulse'
      };
      const result = ThrusterCapabilitySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.mode).toBe('impulse');
      }
    });

    it('rejects negative force magnitude', () => {
      const invalidPayload = {
        id: 't4',
        type: 'physics.thruster',
        forceMagnitudeN: -10.0,
        direction: [0, 0, 1]
      };
      const result = ThrusterCapabilitySchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        const msg = result.error.issues.map((i) => i.message).join('; ');
        expect(msg).toContain('Force magnitude must be non-negative');
      }
    });

    it('rejects zero direction vector', () => {
      const invalidPayload = {
        id: 't5',
        type: 'physics.thruster',
        forceMagnitudeN: 50.0,
        direction: [0, 0, 0]
      };
      const result = ThrusterCapabilitySchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        const msg = result.error.issues.map((i) => i.message).join('; ');
        expect(msg).toContain('Direction vector must be non-zero');
      }
    });

    it('rejects non-finite vector components', () => {
      const invalidPayload = {
        id: 't6',
        type: 'physics.thruster',
        forceMagnitudeN: 50.0,
        direction: [NaN, 0, 1]
      };
      const result = ThrusterCapabilitySchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
    });

    it('discriminates physics.thruster within CapabilitySchema union', () => {
      const payload = {
        id: 't7',
        type: 'physics.thruster',
        forceMagnitudeN: 75.0,
        direction: [0, 0, 1]
      };
      const result = CapabilitySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.type).toBe('physics.thruster');
      }
    });
  });

  describe('physics.spring capability schema', () => {
    it('parses valid spring capability targeting an entity', () => {
      const validPayload = {
        id: 's1',
        type: 'physics.spring',
        targetEntityId: 'box-2',
        stiffness: 150.0,
        damping: 5.0,
        restLengthMeters: 1.5
      };
      const result = SpringCapabilitySchema.safeParse(validPayload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.targetEntityId).toBe('box-2');
        expect(result.data.stiffness).toBe(150.0);
        expect(result.data.damping).toBe(5.0);
        expect(result.data.restLengthMeters).toBe(1.5);
      }
    });

    it('parses valid spring capability targeting a 3D point', () => {
      const validPayload = {
        id: 's1b',
        type: 'physics.spring',
        targetPoint: [0, 10, 0],
        stiffness: 100.0,
        damping: 2.0,
        restLengthMeters: 2.0
      };
      const result = SpringCapabilitySchema.safeParse(validPayload);
      expect(result.success).toBe(true);
    });

    it('rejects spring without targetEntityId or targetPoint', () => {
      const invalidPayload = {
        id: 's1c',
        type: 'physics.spring',
        stiffness: 100.0,
        damping: 2.0,
        restLengthMeters: 2.0
      };
      const result = SpringCapabilitySchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
    });

    it('rejects zero or negative stiffness', () => {
      const invalidZero = {
        id: 's2',
        type: 'physics.spring',
        targetEntityId: 'box-2',
        stiffness: 0.0,
        damping: 5.0,
        restLengthMeters: 1.0
      };
      const resZero = SpringCapabilitySchema.safeParse(invalidZero);
      expect(resZero.success).toBe(false);
      if (!resZero.success) {
        expect(resZero.error.issues[0].message).toContain('Stiffness must be positive');
      }

      const invalidNegative = { ...invalidZero, stiffness: -50.0 };
      const resNeg = SpringCapabilitySchema.safeParse(invalidNegative);
      expect(resNeg.success).toBe(false);
    });

    it('rejects negative rest length', () => {
      const invalidPayload = {
        id: 's3',
        type: 'physics.spring',
        targetEntityId: 'box-2',
        stiffness: 100.0,
        damping: 1.0,
        restLengthMeters: -0.5
      };
      const result = SpringCapabilitySchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('Rest length must be non-negative');
      }
    });

    it('rejects negative damping', () => {
      const invalidPayload = {
        id: 's4',
        type: 'physics.spring',
        targetEntityId: 'box-2',
        stiffness: 100.0,
        damping: -2.0,
        restLengthMeters: 1.0
      };
      const result = SpringCapabilitySchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('Damping must be non-negative');
      }
    });

    it('discriminates physics.spring within CapabilitySchema union', () => {
      const payload = {
        id: 's5',
        type: 'physics.spring',
        targetEntityId: 'target-1',
        stiffness: 200.0,
        damping: 0.0,
        restLengthMeters: 2.0
      };
      const result = CapabilitySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.type).toBe('physics.spring');
      }
    });

    it('validates and discriminates physics.joint capability within CapabilitySchema union', () => {
      const payload = {
        id: 'j1',
        type: 'physics.joint',
        jointType: 'fixed',
        targetEntityId: 'skateboard-1'
      };
      const result = CapabilitySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.type).toBe('physics.joint');
      }
    });
  });

  describe('Multi-Regime Configuration Schemas', () => {
    it('parses macroscopic.mechanics regime config with defaults', () => {
      const res = MacroscopicMechanicsRegimeSchema.safeParse({
        type: 'macroscopic.mechanics'
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.gravity).toEqual([0, -9.81, 0]);
        expect(res.data.defaultFrictionCoefficient).toBe(0.3);
      }
    });

    it('parses electromagnetism regime config', () => {
      const res = ElectromagnetismRegimeSchema.safeParse({
        type: 'electromagnetism',
        magneticFieldVector: [0, 1.5, 0]
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.coulombConstant).toBe(8.9875517923e9);
        expect(res.data.magneticFieldVector).toEqual([0, 1.5, 0]);
      }
    });

    it('parses chemistry.molecular_dynamics regime config', () => {
      const res = ChemistryMolecularDynamicsRegimeSchema.safeParse({
        type: 'chemistry.molecular_dynamics',
        temperatureKelvin: 300
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.temperatureKelvin).toBe(300);
        expect(res.data.lennardJones.sigmaMeters).toBe(3.4e-10);
      }
    });

    it('rejects negative temperature in chemistry regime', () => {
      const res = ChemistryMolecularDynamicsRegimeSchema.safeParse({
        type: 'chemistry.molecular_dynamics',
        temperatureKelvin: -10
      });
      expect(res.success).toBe(false);
    });

    it('parses quantum.mechanics regime config', () => {
      const res = QuantumMechanicsRegimeSchema.safeParse({
        type: 'quantum.mechanics',
        probabilityDensityGridResolution: [64, 64, 64]
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.probabilityDensityGridResolution).toEqual([64, 64, 64]);
      }
    });

    it('parses relativity regime config and rejects Lorentz factor < 1', () => {
      const valid = RelativityRegimeSchema.safeParse({
        type: 'relativity',
        speedOfLight: 3e8,
        lorentzFactorThreshold: 1.001
      });
      expect(valid.success).toBe(true);

      const invalid = RelativityRegimeSchema.safeParse({
        type: 'relativity',
        lorentzFactorThreshold: 0.5
      });
      expect(invalid.success).toBe(false);
    });

    it('discriminates all 5 regimes in RegimeConfigSchema', () => {
      const regimes = [
        { type: 'macroscopic.mechanics' },
        { type: 'electromagnetism' },
        { type: 'chemistry.molecular_dynamics' },
        { type: 'quantum.mechanics' },
        { type: 'relativity' }
      ];

      for (const r of regimes) {
        const parsed = RegimeConfigSchema.safeParse(r);
        expect(parsed.success).toBe(true);
      }
    });
  });

  describe('Multi-Regime Entity Capabilities', () => {
    it('parses electromagnetism.charge capability', () => {
      const res = ElectricChargeCapabilitySchema.safeParse({
        id: 'c1',
        type: 'electromagnetism.charge',
        chargeCoulombs: 1.602e-19
      });
      expect(res.success).toBe(true);
    });

    it('parses chemistry.molecularBond capability', () => {
      const res = MolecularBondCapabilitySchema.safeParse({
        id: 'b1',
        type: 'chemistry.molecularBond',
        targetEntityId: 'atom-2',
        bondOrder: 'double',
        equilibriumDistanceMeters: 1.2e-10,
        bondStiffness: 500
      });
      expect(res.success).toBe(true);
    });

    it('parses quantum.wavePacket capability', () => {
      const res = QuantumWavePacketCapabilitySchema.safeParse({
        id: 'q1',
        type: 'quantum.wavePacket',
        centerPosition: [0, 0, 0],
        momentumVector: [0, 0, 1e-24],
        widthMeters: 1e-9
      });
      expect(res.success).toBe(true);
    });

    it('parses relativity.frame capability', () => {
      const res = RelativisticFrameCapabilitySchema.safeParse({
        id: 'r1',
        type: 'relativity.frame',
        restMassKg: 100.0,
        properTimeSeconds: 12.5
      });
      expect(res.success).toBe(true);
    });
  });

  describe('Document Migration, Normalization & Semantic Compatibility', () => {
    it('migrates legacy chemistry.molecular string to chemistry.molecular_dynamics', () => {
      const raw = {
        schemaVersion: '1.0.0',
        id: 'legacy-chem',
        name: 'Legacy Molecule',
        version: 1,
        regime: 'chemistry.molecular',
        entities: {}
      };
      const migrated = migrateWorldDocument(raw) as any;
      expect(migrated.regime).toBe('chemistry.molecular_dynamics');
    });

    it('normalizes shorthand regime string into canonical regimeConfig object', () => {
      const doc = {
        schemaVersion: '1.0.0',
        id: 'shorthand-regime',
        name: 'EM World',
        version: 1,
        regime: 'electromagnetism',
        entities: {}
      };

      const normalized = normalizeWorldDocument(doc as any);
      expect(normalized.document.regimeConfig).toBeDefined();
      if (normalized.document.regimeConfig && normalized.document.regimeConfig.type === 'electromagnetism') {
        expect(normalized.document.regimeConfig.type).toBe('electromagnetism');
        expect(normalized.document.regimeConfig.coulombConstant).toBe(8.9875517923e9);
      }
    });

    it('semantic compatibility checks flag missing spring target entity', () => {
      const doc = {
        schemaVersion: '1.0.0',
        id: 'bad-spring',
        name: 'Bad Spring',
        version: 1,
        entities: {
          e1: {
            id: 'e1',
            name: 'Entity 1',
            capabilities: [
              { id: 'rb1', type: 'physics.rigidBody', isStatic: false, massKg: 1.0 },
              { id: 's1', type: 'physics.spring', targetEntityId: 'non-existent-entity', stiffness: 10, damping: 1, restLengthMeters: 1 }
            ]
          }
        }
      };

      expect(() => validateSemanticCompatibility(doc as any)).toThrow('Semantic Error: Entity \'e1\' spring capability targets non-existent entity \'non-existent-entity\'');
    });
  });
});
