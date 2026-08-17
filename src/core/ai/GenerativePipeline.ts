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
import { WorldDesignContext, WorldIntelligence } from './WorldIntelligence';
import {
  LearningWorldIntent,
  WorldCompilationResult,
  WorldIntelligenceTrace,
  WorldIntelligenceTraceSchema
} from './intelligenceSchemas';

export type GenerativePipelineProgress = Readonly<{
  stage: 'routing' | 'design' | 'compile' | 'validate' | 'revise' | 'ready';
  message: string;
}>;

export type GenerativePipelineOptions = Readonly<{
  traceId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: GenerativePipelineProgress) => void;
}>;

export class GenerativePipeline {
  /**
   * Complete open-ended generative pipeline orchestrating:
   * Prompt → WorldPlan → Plan Validation → Capability Resolution → ResolvedWorldPlan → Deterministic WorldBuilder → WorldCommand[] → Candidate World → Structural Validation / Repair → Execution → Observable Measurement → Behavioral Expectation Testing → Causal Perturbation Probes → Targeted Behavioral Repair → Simulation Ready
   */
  public static async generateWorld(
    prompt: string,
    providerMode?: 'server',
    modelName: string = 'gemini-3.6-flash',
    designContext?: Omit<WorldDesignContext, 'learnerPrompt'>,
    generationOptions: GenerativePipelineOptions = {}
  ): Promise<GenerativeWorldResult> {
    logger.info('ai', 'pipeline.start', { prompt, traceId: generationOptions.traceId });

    const useServerIntelligence = providerMode === 'server' || import.meta.env.MODE !== 'test';
    if (useServerIntelligence) {
      return this.generateIntelligentWorld(prompt, modelName, undefined, designContext, generationOptions);
    }

    let structuralRepairAttempts = 0;
    let behavioralRepairAttempts = 0;

    // 1. World Planning Layer (Prompt -> WorldPlan)
    let plan: WorldPlan;
    try {
      plan = await WorldPlanner.generatePlan(prompt);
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
    const entityCount = plan.entities?.length ?? Object.keys(candidateDoc.entities).length;
    const varCount = plan.manipulableVariables?.length ?? (candidateDoc.metadata?.manipulableVariables as any[])?.length ?? 0;
    const userFacingSummary = `Generated 3D simulation for "${plan.learningGoal || plan.prompt}". Modelled ${entityCount} entities with ${varCount} manipulable parameters.`;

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

  public static async generateFromIntent(
    prompt: string,
    intent: LearningWorldIntent,
    modelName: string = 'gemini-3.6-flash',
    generationOptions: GenerativePipelineOptions = {}
  ): Promise<GenerativeWorldResult> {
    return this.generateIntelligentWorld(prompt, modelName, intent, undefined, generationOptions);
  }

  private static async generateIntelligentWorld(
    prompt: string,
    modelName: string,
    suppliedIntent?: LearningWorldIntent,
    designContext?: Omit<WorldDesignContext, 'learnerPrompt'>,
    generationOptions: GenerativePipelineOptions = {}
  ): Promise<GenerativeWorldResult> {
    const pipelineStarted = performance.now();
    const promptSubmittedAt = new Date().toISOString();
    const stages: WorldIntelligenceTrace['stages'] = [];
    const trace: WorldIntelligenceTrace = {
      traceId: generationOptions.traceId ?? globalThis.crypto?.randomUUID?.() ?? `trace-${Date.now()}`,
      learnerPrompt: prompt,
      stages,
      validationFailures: [],
      visualCritiques: [],
      visualCorrectionDecisions: [],
      milestones: { promptSubmittedAt },
      fallbackUsed: false,
      finalStatus: 'pending'
    };
    const reportProgress = (progress: GenerativePipelineProgress) => {
      generationOptions.onProgress?.(progress);
      logger.info('ai', 'pipeline.progress', {
        traceId: trace.traceId,
        stage: progress.stage,
        message: progress.message
      });
    };
    const options = {
      model: modelName,
      traceId: trace.traceId,
      signal: generationOptions.signal,
      onTrace: (stage: WorldIntelligenceTrace['stages'][number]) => {
        stages.push(stage);
        logger.info('ai', 'ai.gateway.trace', {
          traceId: trace.traceId,
          backendRequestId: stage.requestId,
          operation: stage.operation,
          attempt: stage.attempt,
          status: stage.status,
          latencyMs: stage.latencyMs
        });
      }
    };
    let intent: LearningWorldIntent;

    try {
      reportProgress({ stage: 'design', message: 'Designing the learner experience and causal relationships.' });
      intent = suppliedIntent ?? await WorldIntelligence.designLearningWorld({ learnerPrompt: prompt, ...designContext }, options);
      trace.milestones = {
        ...trace.milestones!,
        semanticIntentReadyMs: performance.now() - pipelineStarted
      };
    } catch (error) {
      trace.finalStatus = 'failed';
      return {
        success: false,
        structuralRepairAttempts: 0,
        behavioralRepairAttempts: 0,
        errors: [`World design failed: ${error instanceof Error ? error.message : String(error)}`],
        intelligenceTrace: WorldIntelligenceTraceSchema.parse(trace)
      };
    }

    let compilation: WorldCompilationResult;
    try {
      reportProgress({ stage: 'compile', message: 'Compiling the design into documented capabilities.' });
      compilation = await WorldIntelligence.compileLearningWorld(intent, options);
    } catch (error) {
      trace.finalStatus = 'failed';
      return {
        success: false,
        worldIntent: intent,
        structuralRepairAttempts: 0,
        behavioralRepairAttempts: 0,
        errors: [`World compilation failed: ${error instanceof Error ? error.message : String(error)}`],
        intelligenceTrace: WorldIntelligenceTraceSchema.parse(trace)
      };
    }

    if (compilation.status === 'unsupported') {
      const unsupportedFailures = compilation.unsupported.map(item =>
        `${item.requestedSemanticCapability}: ${item.reason}; documented alternatives: ${item.availableAlternatives.join(', ') || 'none'}`
      );
      if (compilation.alternateRepresentation) {
        unsupportedFailures.push(`Compiler-proposed alternate representation: ${compilation.alternateRepresentation}`);
      }
      try {
        reportProgress({ stage: 'revise', message: 'Adapting the design to supported capabilities.' });
        compilation = await WorldIntelligence.reviseAfterValidationFailure({
          intent,
          failedCompilation: compilation,
          failures: unsupportedFailures
        }, options);
      } catch (revisionError) {
        trace.validationFailures.push(`Unsupported-capability revision failed: ${revisionError instanceof Error ? revisionError.message : String(revisionError)}`);
      }
    }

    if (compilation.status === 'unsupported') {
      trace.finalStatus = 'unsupported';
      return {
        success: false,
        worldIntent: intent,
        unsupportedCapabilities: compilation.unsupported,
        structuralRepairAttempts: 0,
        behavioralRepairAttempts: 0,
        errors: compilation.unsupported.map(item => `${item.requestedSemanticCapability}: ${item.reason}`),
        intelligenceTrace: WorldIntelligenceTraceSchema.parse(trace)
      };
    }

    const maximumValidationRevisions = 2;
    let structuralRepairAttempts = 0;
    let canonicalDocument: CanonicalWorldDocument | undefined;
    let runtime: WorldRuntime | undefined;

    for (let attempt = 0; attempt <= maximumValidationRevisions; attempt++) {
      if (compilation.status === 'unsupported') break;
      try {
        reportProgress({
          stage: 'validate',
          message: attempt === 0
            ? 'Validating, normalizing, and checking projection parity.'
            : 'Re-validating the repaired candidate world.'
        });
        const closure = compilation.experimentClosure;
        const enriched = {
          ...compilation.document,
          metadata: {
            ...compilation.document.metadata,
            learningWorld: {
              intent,
              experimentClosure: closure,
              compiledCapabilities: compilation.compiledCapabilities,
              intelligenceTraceId: trace.traceId
            }
          }
        };
        const migrated = migrateWorldDocument(enriched);
        const validated = validateWorldDocument(migrated);
        validateSemanticCompatibility(validated);
        canonicalDocument = normalizeWorldDocument(validated).document;
        runtime = await WorldRuntime.create(canonicalDocument);
        const parity = runtime.validateProjectionParity();
        if (!parity.valid) throw new Error(parity.errors.join(' · '));
        const numericalStability = runtime.probeNumericalStability();
        if (!numericalStability.valid) throw new Error(numericalStability.errors.join(' · '));
        trace.milestones = {
          ...trace.milestones!,
          executableWorldReadyMs: performance.now() - pipelineStarted
        };
        break;
      } catch (error) {
        runtime?.physics?.dispose();
        runtime = undefined;
        canonicalDocument = undefined;
        const failure = error instanceof Error ? error.message : String(error);
        trace.validationFailures.push(failure);
        if (attempt >= maximumValidationRevisions) break;
        structuralRepairAttempts++;
        try {
          reportProgress({ stage: 'revise', message: 'Repairing deterministic validation failures.' });
          compilation = await WorldIntelligence.reviseAfterValidationFailure({
            intent,
            failedCompilation: compilation,
            failures: [failure]
          }, options);
        } catch (revisionError) {
          trace.validationFailures.push(`Revision failed: ${revisionError instanceof Error ? revisionError.message : String(revisionError)}`);
          break;
        }
      }
    }

    if (compilation.status === 'unsupported') {
      trace.finalStatus = 'unsupported';
      return {
        success: false,
        worldIntent: intent,
        unsupportedCapabilities: compilation.unsupported,
        structuralRepairAttempts,
        behavioralRepairAttempts: 0,
        errors: compilation.unsupported.map(item => `${item.requestedSemanticCapability}: ${item.reason}`),
        intelligenceTrace: WorldIntelligenceTraceSchema.parse(trace)
      };
    }

    if (!canonicalDocument || !runtime) {
      trace.finalStatus = 'failed';
      return {
        success: false,
        worldIntent: intent,
        experimentClosure: compilation.experimentClosure,
        structuralRepairAttempts,
        behavioralRepairAttempts: 0,
        errors: trace.validationFailures.length > 0
          ? trace.validationFailures
          : ['World compilation did not produce a valid candidate runtime'],
        intelligenceTrace: WorldIntelligenceTraceSchema.parse(trace)
      };
    }

    const plan = this.legacyPlanProjection(prompt, intent, canonicalDocument);
    const parity = runtime.validateProjectionParity();
    runtime.physics?.dispose();
    trace.finalStatus = 'success';
    logger.info('ai', 'pipeline.intelligentComplete', {
      traceId: trace.traceId,
      model: modelName,
      entityCount: Object.keys(canonicalDocument.entities).length,
      compiledCapabilities: compilation.compiledCapabilities,
      structuralRepairAttempts
    });

    return {
      success: true,
      document: canonicalDocument,
      plan,
      commands: [],
      evidence: {
        schemaValid: true,
        runtimeValid: parity.valid,
        behaviorValid: parity.valid,
        expectations: [],
        observables: {},
        warnings: parity.errors
      },
      structuralRepairAttempts,
      behavioralRepairAttempts: 0,
      userFacingSummary: compilation.summary,
      worldIntent: intent,
      experimentClosure: compilation.experimentClosure,
      intelligenceTrace: WorldIntelligenceTraceSchema.parse(trace)
    };
  }

  private static legacyPlanProjection(
    prompt: string,
    intent: LearningWorldIntent,
    document: CanonicalWorldDocument
  ): WorldPlan {
    const entities = Object.values(document.entities).map(entity => {
      const visual = entity.capabilities.find(capability => capability.type === 'visual.mesh');
      const rigidBody = entity.capabilities.find(capability => capability.type === 'physics.rigidBody');
      return {
        id: entity.id,
        name: entity.name,
        role: 'compiled-capability-entity',
        description: entity.name,
        shape: visual?.type === 'visual.mesh' ? visual.shape.type : undefined,
        sizeMeters: visual?.type === 'visual.mesh' ? visual.shape.sizeMeters : undefined,
        isStatic: rigidBody?.type === 'physics.rigidBody' ? rigidBody.isStatic : true,
        initialPosition: entity.transform?.position,
        massKg: rigidBody?.type === 'physics.rigidBody' ? rigidBody.massKg : undefined,
        color: visual?.type === 'visual.mesh' ? visual.color : undefined,
        capabilities: entity.capabilities.map(capability => capability.type)
      };
    });
    const causalParameters = Object.values(document.entities).flatMap(entity => entity.capabilities.flatMap(capability =>
      capability.type === 'simulation.causalModel'
        ? capability.parameters.map(parameter => ({
            id: parameter.id,
            name: parameter.label,
            targetEntityId: entity.id,
            property: parameter.id,
            min: parameter.minimum,
            max: parameter.maximum,
            step: parameter.step,
            initialValue: parameter.value,
            unit: parameter.unit
          }))
        : []
    ));
    return {
      prompt,
      learningGoal: intent.learningGoal,
      phenomena: intent.phenomenon.governingIdeas,
      entities,
      relationships: [],
      constraints: [],
      initialConditions: {},
      manipulableVariables: causalParameters,
      expectedBehaviors: [],
      measurableObservables: [],
      requiredCapabilities: Array.from(new Set(entities.flatMap(entity => entity.capabilities ?? [])))
    };
  }
}
