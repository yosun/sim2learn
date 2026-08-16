import { WorldPlanner } from './WorldPlanner';
import { CapabilityGuard } from './CapabilityGuard';
import { CapabilityResolver } from './CapabilityResolver';
import { WorldBuilder } from './WorldBuilder';
import { AutoRepairLoop } from './AutoRepairLoop';
import { PostExecutionInspector } from './PostExecutionInspector';
import { GenerativeWorldResult, WorldPlan, ResolvedWorldPlan, InspectionEvidence } from './types';
import { CanonicalWorldDocument } from '../document/schema';
import { WorldRuntime } from '../runtime/WorldRuntime';
import { migrateWorldDocument, validateWorldDocument, validateSemanticCompatibility, normalizeWorldDocument } from '../document/pipeline';
import { logger } from '../logging/Logger';

export class GenerativePipeline {
  /**
   * Complete open-ended generative pipeline orchestrating:
   * Prompt → WorldPlan → Plan Validation → Capability Resolution → ResolvedWorldPlan → Deterministic WorldBuilder → WorldCommand[] → Candidate World → Structural Validation / Repair → Execution → Observable Measurement → Behavioral Expectation Testing → Causal Perturbation Probes → Targeted Behavioral Repair → Simulation Ready
   */
  public static async generateWorld(
    prompt: string,
    apiKey?: string,
    modelName: string = 'gemini-3.7-flash'
  ): Promise<GenerativeWorldResult> {
    logger.info('ai', 'pipeline.start', { prompt });

    let structuralRepairAttempts = 0;
    let behavioralRepairAttempts = 0;

    // 1. World Planning Layer (Prompt -> WorldPlan)
    let plan: WorldPlan;
    try {
      plan = await WorldPlanner.generatePlan(prompt, apiKey, modelName);
    } catch (err: any) {
      return {
        success: false,
        structuralRepairAttempts: 0,
        behavioralRepairAttempts: 0,
        errors: [`World Planner failed: ${err?.message || String(err)}`]
      };
    }

    // 2. Plan Validation
    const planCapCheck = CapabilityGuard.validatePlanCapabilities(plan);
    if (!planCapCheck.valid) {
      logger.warn('ai', 'pipeline.planCapWarning', { errors: planCapCheck.errors });
      plan.requiredCapabilities = planCapCheck.resolvedCapabilities;
    }

    // 3. Capability Resolution (WorldPlan -> ResolvedWorldPlan) [Refinement 8 & 10]
    let resolvedPlan: ResolvedWorldPlan = CapabilityResolver.resolvePlan(plan);

    // 4. Deterministic WorldBuilder (ResolvedWorldPlan -> ValidatedWorldDocument & WorldCommand[]) [Refinement 8]
    let { document, commands } = WorldBuilder.buildWorldFromResolvedPlan(resolvedPlan);

    // 5. Structural Validation & Auto-Repair Loop (Pre-Execution)
    let candidateDoc: CanonicalWorldDocument = document;
    let isStructurallyValid = false;

    while (structuralRepairAttempts < AutoRepairLoop.MAX_STRUCTURAL_ATTEMPTS && !isStructurallyValid) {
      try {
        const migrated = migrateWorldDocument(candidateDoc);
        const validated = validateWorldDocument(migrated);
        validateSemanticCompatibility(validated);
        const normalized = normalizeWorldDocument(validated);
        candidateDoc = normalized.document;
        isStructurallyValid = true;
      } catch (err: any) {
        structuralRepairAttempts++;
        logger.warn('ai', 'pipeline.structuralError', { attempt: structuralRepairAttempts, error: err?.message });
        if (structuralRepairAttempts >= AutoRepairLoop.MAX_STRUCTURAL_ATTEMPTS) {
          return {
            success: false,
            plan,
            resolvedPlan,
            structuralRepairAttempts,
            behavioralRepairAttempts,
            errors: [`Structural validation failed after ${AutoRepairLoop.MAX_STRUCTURAL_ATTEMPTS} repair attempts: ${err?.message}`]
          };
        }
        candidateDoc = await AutoRepairLoop.repairStructuralErrors(candidateDoc, [err?.message || String(err)]);
      }
    }

    // 6. Candidate Construction & Runtime Instantiation
    let runtime: WorldRuntime;
    try {
      runtime = await WorldRuntime.create(candidateDoc);
    } catch (err: any) {
      return {
        success: false,
        plan,
        resolvedPlan,
        structuralRepairAttempts,
        behavioralRepairAttempts,
        errors: [`WorldRuntime candidate creation failed: ${err?.message || String(err)}`]
      };
    }

    // 7. Execute, Observe, Behavioral Expectation Testing & Causal Perturbation Probes [Refinement 9]
    let evidence: InspectionEvidence = await PostExecutionInspector.inspectWorld(runtime, plan, 60);

    // 8. Targeted Behavioral Auto-Repair Loop (Post-Execution with Provenance) [Refinement 10]
    while (!evidence.behaviorValid && behavioralRepairAttempts < AutoRepairLoop.MAX_BEHAVIORAL_ATTEMPTS) {
      behavioralRepairAttempts++;
      logger.info('ai', 'pipeline.behavioralRepairAttempt', { attempt: behavioralRepairAttempts, failedCount: evidence.expectations.filter(e => !e.passed).length });

      // Dispose existing candidate physics before reconstruction
      if (runtime.physics) {
        runtime.physics.dispose();
      }

      const repaired = await AutoRepairLoop.repairBehavioralErrors(candidateDoc, plan, evidence);
      candidateDoc = repaired.document;
      plan = repaired.plan;
      resolvedPlan = CapabilityResolver.resolvePlan(plan);

      try {
        runtime = await WorldRuntime.create(candidateDoc);
        evidence = await PostExecutionInspector.inspectWorld(runtime, plan, 60);
      } catch (err: any) {
        logger.warn('ai', 'pipeline.behavioralReconstructFail', { error: err?.message });
        break;
      }
    }

    // Summary description for normal user experience
    const userFacingSummary = `Generated 3D simulation for "${plan.learningGoal}". Modelled ${plan.entities.length} entities with ${plan.manipulableVariables.length} manipulable parameters.`;

    logger.info('ai', 'pipeline.complete', {
      success: true,
      structuralRepairAttempts,
      behavioralRepairAttempts,
      behaviorValid: evidence.behaviorValid,
      causalProbesCount: evidence.causalProbes?.length || 0
    });

    return {
      success: true,
      document: candidateDoc,
      plan,
      resolvedPlan,
      commands,
      evidence,
      structuralRepairAttempts,
      behavioralRepairAttempts,
      userFacingSummary
    };
  }
}
