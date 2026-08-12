import { CanonicalWorldDocument } from '../document/schema';
import { WorldPlan, InspectionEvidence } from './types';
import { migrateWorldDocument, validateWorldDocument, validateSemanticCompatibility, normalizeWorldDocument } from '../document/pipeline';
import { logger } from '../logging/Logger';

export class AutoRepairLoop {
  public static readonly MAX_STRUCTURAL_ATTEMPTS = 3;
  public static readonly MAX_BEHAVIORAL_ATTEMPTS = 2;

  /**
   * Performs structural repair on a draft document prior to simulation execution.
   * Fixes Zod schema violations, missing mandatory fields, invalid capability references, and bad quaternions.
   */
  public static async repairStructuralErrors(
    draftDoc: CanonicalWorldDocument,
    errors: string[]
  ): Promise<CanonicalWorldDocument> {
    logger.info('ai', 'repair.structural.start', { errorCount: errors.length, firstError: errors[0] });

    const repaired: CanonicalWorldDocument = JSON.parse(JSON.stringify(draftDoc));

    for (const err of errors) {
      const lower = err.toLowerCase();

      // 1. Dynamic RigidBody missing mass
      if (lower.includes('dynamic rigidbody but no valid masskg') || lower.includes('masskg')) {
        for (const entity of Object.values(repaired.entities)) {
          for (const cap of entity.capabilities) {
            if (cap.type === 'physics.rigidBody' && !cap.isStatic && (cap.massKg === undefined || cap.massKg <= 0)) {
              cap.massKg = 2.0;
              logger.info('ai', 'repair.structural.applied', { fix: 'Injected default massKg: 2.0', entityId: entity.id });
            }
          }
        }
      }

      // 2. Collider without RigidBody
      if (lower.includes('collider but no rigidbody capability')) {
        for (const entity of Object.values(repaired.entities)) {
          const hasCollider = entity.capabilities.some(c => c.type === 'physics.collider');
          const hasRB = entity.capabilities.some(c => c.type === 'physics.rigidBody');
          if (hasCollider && !hasRB) {
            entity.capabilities.unshift({
              id: `${entity.id}-rb-repaired`,
              type: 'physics.rigidBody',
              isStatic: true
            });
            logger.info('ai', 'repair.structural.applied', { fix: 'Added missing rigidBody capability', entityId: entity.id });
          }
        }
      }

      // 3. Invalid targetEntityId reference in spring, joint, or module
      if (lower.includes('non-existent entity') || lower.includes('unknown entity')) {
        for (const entity of Object.values(repaired.entities)) {
          entity.capabilities = entity.capabilities.filter(cap => {
            if (cap.type === 'physics.spring' && cap.targetEntityId && !repaired.entities[cap.targetEntityId]) {
              logger.info('ai', 'repair.structural.applied', { fix: 'Stripped spring capability targeting non-existent entity', targetId: cap.targetEntityId });
              return false;
            }
            if (cap.type === 'physics.joint' && cap.targetEntityId && !repaired.entities[cap.targetEntityId]) {
              logger.info('ai', 'repair.structural.applied', { fix: 'Stripped joint capability targeting non-existent entity', targetId: cap.targetEntityId });
              return false;
            }
            return true;
          });
        }
      }

      // 4. Invalid Quaternion
      if (lower.includes('quaternion') || lower.includes('magnitude must be nonzero')) {
        for (const entity of Object.values(repaired.entities)) {
          if (entity.transform?.rotation?.type === 'quaternion') {
            const q = entity.transform.rotation.value;
            const magSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
            if (!Number.isFinite(magSq) || magSq <= 1e-8) {
              entity.transform.rotation.value = [0, 0, 0, 1];
              logger.info('ai', 'repair.structural.applied', { fix: 'Reset identity quaternion [0,0,0,1]', entityId: entity.id });
            }
          }
        }
      }
    }

    // Run pipeline validation on repaired document
    const migrated = migrateWorldDocument(repaired);
    const validated = validateWorldDocument(migrated);
    validateSemanticCompatibility(validated);
    const normalized = normalizeWorldDocument(validated);

    return normalized.document;
  }

  /**
   * Refinement 10: Targeted Behavioral Repair using Provenance Tracing.
   * Uses provenance to identify the exact entity and capability responsible for unfulfilled expectations,
   * modifying only the single relevant component rather than mutating the entire world.
   */
  public static async repairBehavioralErrors(
    doc: CanonicalWorldDocument,
    plan: WorldPlan,
    evidence: InspectionEvidence
  ): Promise<{ document: CanonicalWorldDocument; plan: WorldPlan }> {
    logger.info('ai', 'repair.behavioral.start', { failedExpectations: evidence.expectations.filter(e => !e.passed).length });

    const repairedDoc: CanonicalWorldDocument = JSON.parse(JSON.stringify(doc));
    const repairedPlan: WorldPlan = JSON.parse(JSON.stringify(plan));

    for (const exp of evidence.expectations) {
      if (exp.passed) continue;

      // Use Provenance Trace if available to find target entity
      const targetEntityId = exp.provenance?.conceptualEntityId || exp.targetEntityId;
      if (!targetEntityId) continue;

      const targetEntity = repairedDoc.entities[targetEntityId];
      if (!targetEntity) continue;

      // Targeted Fix 1: Entity failed to move (sustained_motion / non_zero)
      if (exp.description.includes('speed') || exp.description.includes('motion')) {
        const rbCap = targetEntity.capabilities.find((c: any) => c.type === 'physics.rigidBody');
        if (rbCap && rbCap.type === 'physics.rigidBody') {
          if (rbCap.isStatic) {
            rbCap.isStatic = false;
            rbCap.massKg = 2.0;
            logger.info('ai', 'repair.behavioral.targetedApplied', {
              provenance: exp.provenance,
              fix: 'Converted static body to dynamic for motion',
              targetEntityId
            });
          }
        }

        // Elevate position if clipped underground
        if (targetEntity.transform?.position && targetEntity.transform.position[1] < 0.2) {
          targetEntity.transform.position[1] = 2.0;
          logger.info('ai', 'repair.behavioral.targetedApplied', {
            provenance: exp.provenance,
            fix: 'Elevated initial Y position to 2.0m to prevent ground clip',
            targetEntityId
          });
        }
      }

      // Targeted Fix 2: Orbital collapse / crash into central body
      if (exp.id.includes('orbit') || exp.description.includes('orbital')) {
        const orbitalForceCap = targetEntity.capabilities.find((c: any) => c.type === 'physics.forceField');
        if (orbitalForceCap && orbitalForceCap.type === 'physics.forceField') {
          if (targetEntity.transform?.position) {
            targetEntity.transform.position[0] = Math.max(6.0, targetEntity.transform.position[0] * 1.5);
            logger.info('ai', 'repair.behavioral.targetedApplied', {
              provenance: exp.provenance,
              fix: 'Adjusted orbital radius outward for orbit stability',
              targetEntityId
            });
          }
        }
      }
    }

    return { document: repairedDoc, plan: repairedPlan };
  }
}
