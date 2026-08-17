import { z } from 'zod';
import { CanonicalWorldDocument } from '../document/schema';
import {
  ExperimentClosure,
  IntelligenceStageTrace,
  LearnerEpisode,
  LearnerModelUpdate,
  LearnerModelUpdateSchema,
  LearningWorldIntent,
  LearningWorldIntentSchema,
  NextExperimentDecision,
  NextExperimentDecisionSchema,
  WorldActionResponse,
  WorldActionResponseSchema,
  WorldCompilationResult,
  WorldCompilationResultSchema,
  WorldCriticResult,
  WorldCriticResultSchema
} from './intelligenceSchemas';
import { WorldIntelligenceGatewayClient } from './WorldIntelligenceGatewayClient';
import { ActiveExperimentContext, IntentClassificationResult } from '../mastery/modificationSchema';
import { ExplanatoryGenerationContext } from '../mastery/schema';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';

export type WorldDesignContext = Readonly<{
  learnerPrompt: string;
  currentLearningObjective?: string;
  currentIntent?: LearningWorldIntent;
  currentWorld?: CanonicalWorldDocument;
  recentInteractionHistory?: readonly string[];
  learnerEpisode?: LearnerEpisode;
  curriculumRequirements?: readonly string[];
}>;

export type WorldIntelligenceOptions = Readonly<{
  model?: string;
  traceId?: string;
  signal?: AbortSignal;
  onTrace?: (trace: IntelligenceStageTrace) => void;
}>;

export type RenderedWorldCritiqueContext = Readonly<{
  intent: LearningWorldIntent;
  document: CanonicalWorldDocument;
  screenshotDataUrl: string;
  validationEvidence: readonly string[];
  recentInteractionHistory?: readonly string[];
}>;

function requestOptions(options: WorldIntelligenceOptions, timeoutMs?: number) {
  return {
    signal: options.signal,
    onTrace: options.onTrace,
    timeoutMs
  };
}

export class WorldIntelligence {
  public static async isBackendConfigured(signal?: AbortSignal): Promise<boolean> {
    return (await WorldIntelligenceGatewayClient.status(signal)).configured;
  }

  public static async designLearningWorld(
    context: WorldDesignContext,
    options: WorldIntelligenceOptions = {}
  ): Promise<LearningWorldIntent> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'designLearningWorld',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input: {
        ...context,
        recentInteractionHistory: context.recentInteractionHistory
          ? [...context.recentInteractionHistory]
          : undefined,
        curriculumRequirements: context.curriculumRequirements
          ? [...context.curriculumRequirements]
          : undefined
      }
    }, LearningWorldIntentSchema, requestOptions(options));
  }

  public static async compileLearningWorld(
    intent: LearningWorldIntent,
    options: WorldIntelligenceOptions = {}
  ): Promise<WorldCompilationResult> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'compileLearningWorld',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input: LearningWorldIntentSchema.parse(intent)
    }, WorldCompilationResultSchema, requestOptions(options, 195_000));
  }

  public static async reviseAfterValidationFailure(
    input: Readonly<{
      intent: LearningWorldIntent;
      failedCompilation: WorldCompilationResult;
      failures: readonly string[];
    }>,
    options: WorldIntelligenceOptions = {}
  ): Promise<WorldCompilationResult> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'reviseAfterValidationFailure',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input: {
        intent: input.intent,
        failedCompilation: input.failedCompilation,
        failures: [...input.failures]
      }
    }, WorldCompilationResultSchema, requestOptions(options, 195_000));
  }

  public static async critiqueRenderedWorld(
    context: RenderedWorldCritiqueContext,
    options: WorldIntelligenceOptions = {}
  ): Promise<WorldCriticResult> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'critiqueRenderedWorld',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input: {
        ...context,
        validationEvidence: [...context.validationEvidence],
        recentInteractionHistory: context.recentInteractionHistory
          ? [...context.recentInteractionHistory]
          : undefined
      }
    }, WorldCriticResultSchema, requestOptions(options));
  }

  public static async reviseIntentAfterVisualCritique(
    intent: LearningWorldIntent,
    critique: WorldCriticResult,
    options: WorldIntelligenceOptions = {}
  ): Promise<LearningWorldIntent> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'reviseIntentAfterVisualCritique',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input: { intent, critique }
    }, LearningWorldIntentSchema, requestOptions(options));
  }

  public static async updateLearnerModel(
    input: Readonly<{
      intent: LearningWorldIntent;
      episode: LearnerEpisode;
      telemetrySummary: readonly string[];
    }>,
    options: WorldIntelligenceOptions = {}
  ): Promise<LearnerModelUpdate> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'updateLearnerModel',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input: { ...input, telemetrySummary: [...input.telemetrySummary] }
    }, LearnerModelUpdateSchema, requestOptions(options));
  }

  public static async chooseNextExperiment(
    input: Readonly<{ intent: LearningWorldIntent; learnerModel: LearnerModelUpdate }>,
    options: WorldIntelligenceOptions = {}
  ): Promise<NextExperimentDecision> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'chooseNextExperiment',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input
    }, NextExperimentDecisionSchema, requestOptions(options));
  }

  public static async respondToWorldRequest(
    input: Readonly<{
      history: readonly Readonly<{ role: 'user' | 'model'; content: string }>[];
      document: CanonicalWorldDocument;
      recentInteractionHistory?: readonly string[];
    }>,
    options: WorldIntelligenceOptions = {}
  ): Promise<WorldActionResponse> {
    return WorldIntelligenceGatewayClient.request({
      operation: 'respondToWorldRequest',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input: {
        history: [...input.history],
        document: input.document,
        recentInteractionHistory: input.recentInteractionHistory
          ? [...input.recentInteractionHistory]
          : undefined
      }
    }, WorldActionResponseSchema, requestOptions(options));
  }

  public static async classifyExperimentIntent(
    input: Readonly<{
      learnerPrompt: string;
      learningContext: ExplanatoryGenerationContext;
      activeExperimentContext: ActiveExperimentContext;
    }>,
    options: WorldIntelligenceOptions = {}
  ): Promise<IntentClassificationResult> {
    const result = await WorldIntelligenceGatewayClient.request({
      operation: 'classifyExperimentIntent',
      model: options.model ?? DEFAULT_GEMINI_MODEL,
      traceId: options.traceId,
      input
    }, z.unknown(), requestOptions(options));
    return result as IntentClassificationResult;
  }

  public static experimentClosureFromIntent(intent: LearningWorldIntent): ExperimentClosure {
    const firstStage = intent.discoverySequence[0];
    const firstManipulation = intent.manipulables[0];
    const firstObservable = intent.observables.find(observable => observable.importance === 'primary') ?? intent.observables[0];
    const firstMastery = intent.masteryEvidence[0];
    return {
      predictionPrompt: `Before you ${firstStage.learnerAction}, predict what will happen and why.`,
      learnerManipulation: firstManipulation.action,
      observableEvidence: firstObservable.visualEncoding,
      masteryEvidence: firstMastery.behavior
    };
  }
}
