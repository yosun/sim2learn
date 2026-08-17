import { z } from 'zod';
import { CanonicalWorldDocumentSchema } from '../document/schema';
import {
  LearnerEpisodeSchema,
  LearnerModelUpdateSchema,
  LearningWorldIntentSchema,
  IntelligenceStageTraceSchema,
  WorldCompilationResultSchema,
  WorldCriticResultSchema,
} from './intelligenceSchemas';
import { ActiveExperimentContextSchema } from '../mastery/modificationSchema';
import { ExplanatoryGenerationContextSchema } from '../mastery/schema';

export const GeminiRoleSchema = z.enum([
  'world-designer',
  'compiler-assistant',
  'validation-reviser',
  'visual-critic',
  'learner-modeler',
  'experiment-director',
  'world-author',
  'experiment-intent-classifier'
]);
export type GeminiRole = z.infer<typeof GeminiRoleSchema>;

export const GeminiOperationSchema = z.enum([
  'designLearningWorld',
  'compileLearningWorld',
  'reviseAfterValidationFailure',
  'critiqueRenderedWorld',
  'reviseIntentAfterVisualCritique',
  'updateLearnerModel',
  'chooseNextExperiment',
  'respondToWorldRequest',
  'classifyExperimentIntent'
]);
export type GeminiOperation = z.infer<typeof GeminiOperationSchema>;

const RecentInteractionHistorySchema = z.array(z.string()).max(200);

export const WorldDesignContextRequestSchema = z.object({
  learnerPrompt: z.string().min(1).max(20_000),
  currentLearningObjective: z.string().max(20_000).optional(),
  currentIntent: LearningWorldIntentSchema.optional(),
  currentWorld: CanonicalWorldDocumentSchema.optional(),
  recentInteractionHistory: RecentInteractionHistorySchema.optional(),
  learnerEpisode: LearnerEpisodeSchema.optional(),
  curriculumRequirements: z.array(z.string().max(4_000)).max(100).optional()
});

export const RenderedWorldCritiqueRequestSchema = z.object({
  intent: LearningWorldIntentSchema,
  document: CanonicalWorldDocumentSchema,
  screenshotDataUrl: z.string()
    .min(128)
    .max(28_000_000)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,/),
  validationEvidence: z.array(z.string()).max(500),
  recentInteractionHistory: RecentInteractionHistorySchema.optional()
});

export const WorldIntelligenceGatewayRequestSchema = z.discriminatedUnion('operation', [
  z.object({
    operation: z.literal('designLearningWorld'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: WorldDesignContextRequestSchema
  }),
  z.object({
    operation: z.literal('compileLearningWorld'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: LearningWorldIntentSchema
  }),
  z.object({
    operation: z.literal('reviseAfterValidationFailure'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: z.object({
      intent: LearningWorldIntentSchema,
      failedCompilation: WorldCompilationResultSchema,
      failures: z.array(z.string().min(1)).min(1).max(100)
    })
  }),
  z.object({
    operation: z.literal('critiqueRenderedWorld'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: RenderedWorldCritiqueRequestSchema
  }),
  z.object({
    operation: z.literal('reviseIntentAfterVisualCritique'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: z.object({ intent: LearningWorldIntentSchema, critique: WorldCriticResultSchema })
  }),
  z.object({
    operation: z.literal('updateLearnerModel'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: z.object({
      intent: LearningWorldIntentSchema,
      episode: LearnerEpisodeSchema,
      telemetrySummary: z.array(z.string()).max(1_000)
    })
  }),
  z.object({
    operation: z.literal('chooseNextExperiment'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: z.object({ intent: LearningWorldIntentSchema, learnerModel: LearnerModelUpdateSchema })
  }),
  z.object({
    operation: z.literal('respondToWorldRequest'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: z.object({
      history: z.array(z.object({
        role: z.enum(['user', 'model']),
        content: z.string().max(100_000)
      })).min(1).max(200),
      document: CanonicalWorldDocumentSchema,
      recentInteractionHistory: RecentInteractionHistorySchema.optional()
    })
  }),
  z.object({
    operation: z.literal('classifyExperimentIntent'),
    model: z.string().min(1).max(100).optional(),
    traceId: z.string().min(1).max(200).optional(),
    input: z.object({
      learnerPrompt: z.string().min(1).max(20_000),
      learningContext: ExplanatoryGenerationContextSchema,
      activeExperimentContext: ActiveExperimentContextSchema
    })
  })
]);
export type WorldIntelligenceGatewayRequest = z.infer<typeof WorldIntelligenceGatewayRequestSchema>;

export const WorldIntelligenceGatewayResponseSchema = z.object({
  requestId: z.string().min(1),
  data: z.unknown(),
  trace: IntelligenceStageTraceSchema
});
export type WorldIntelligenceGatewayResponse = z.infer<typeof WorldIntelligenceGatewayResponseSchema>;

export const WorldIntelligenceGatewayStatusSchema = z.object({
  configured: z.boolean(),
  transport: z.literal('worldmatica-backend'),
  secretSource: z.enum(['environment', 'runtime-secret', 'unconfigured']),
  allowedModels: z.array(z.string())
});
export type WorldIntelligenceGatewayStatus = z.infer<typeof WorldIntelligenceGatewayStatusSchema>;

export const WorldIntelligenceGatewayErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    requestId: z.string().optional()
  })
});
