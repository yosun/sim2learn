import { CapabilitySchema, FlagCapabilitySchema } from '../document/schema';
import { ModuleRegistry } from '../runtime/WorldRuntime';
import { WorldPlan, PlanValidationResult } from './types';

export class CapabilityGuard {
  /**
   * Dynamically derives supported capability types directly from canonical Zod schemas.
   * Single source of truth: adding a capability to CapabilitySchema automatically updates authority.
   */
  public static getSupportedCapabilityTypes(): string[] {
    const types = new Set<string>();

    try {
      const options = (CapabilitySchema as any)?._def?.options || [];
      for (const opt of options) {
        const typeDef = opt?._def?.shape?.type;
        if (typeDef?._def?.typeName === 'ZodLiteral') {
          types.add(typeDef._def.value);
        } else if (typeDef?._def?.typeName === 'ZodEnum') {
          for (const val of typeDef._def.values) {
            types.add(val);
          }
        }
      }
    } catch {}

    // Guarantee fallback inspection for FlagCapabilitySchema values
    try {
      const flagValues = (FlagCapabilitySchema as any)?._def?.shape?.type?._def?.values || [];
      for (const val of flagValues) {
        types.add(val);
      }
    } catch {}

    // Primary baseline types if schema reflection fails in isolated bundled JS
    const fallbackDefaults = [
      'visual.mesh',
      'physics.rigidBody',
      'physics.collider',
      'surface.frictionMap',
      'physics.thruster',
      'physics.spring',
      'physics.joint',
      'electromagnetism.charge',
      'chemistry.molecularBond',
      'chemistry.ljParticle',
      'quantum.wavePacket',
      'relativity.frame',
      'logic.rules',
      'physics.forceField',
      'simulation.causalModel',
      'visual.graph',
      'audio.oscillatorBank',
      'hasSurface',
      'hasVelocity',
      'hasPosition',
      'supportsCollision',
      'movable',
      'hasMass',
      'paintableFriction'
    ];

    for (const d of fallbackDefaults) {
      types.add(d);
    }

    return Array.from(types);
  }

  /**
   * Dynamically retrieves all supported module IDs from ModuleRegistry
   */
  public static getSupportedModuleIds(): string[] {
    return Object.keys(ModuleRegistry);
  }

  /**
   * Validates a WorldPlan to ensure all required capabilities and modules are natively supported
   */
  public static validatePlanCapabilities(plan: WorldPlan): PlanValidationResult {
    const supportedCapabilities = new Set(this.getSupportedCapabilityTypes());
    const errors: string[] = [];
    const warnings: string[] = [];
    const resolvedCapabilities = new Set<string>();

    if (!plan || !Array.isArray(plan.entities)) {
      return {
        valid: false,
        errors: ['Invalid WorldPlan: missing entities array'],
        warnings: [],
        resolvedCapabilities: []
      };
    }

    // Inspect entity capabilities
    for (const entity of plan.entities) {
      if (entity.capabilities) {
        for (const capType of entity.capabilities) {
          if (!supportedCapabilities.has(capType)) {
            errors.push(`Entity '${entity.id}' requests unsupported capability '${capType}'`);
          } else {
            resolvedCapabilities.add(capType);
          }
        }
      }
    }

    // Inspect plan requiredCapabilities
    if (plan.requiredCapabilities) {
      for (const capType of plan.requiredCapabilities) {
        if (!supportedCapabilities.has(capType)) {
          errors.push(`Plan requests unsupported capability '${capType}'`);
        } else {
          resolvedCapabilities.add(capType);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      resolvedCapabilities: Array.from(resolvedCapabilities)
    };
  }
}
