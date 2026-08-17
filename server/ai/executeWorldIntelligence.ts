import { CAPABILITY_MANIFEST } from '../../src/core/ai/capabilityManifest.ts';
import { WorldIntelligenceGatewayRequestSchema } from '../../src/core/ai/intelligenceGatewaySchemas.ts';
import type { WorldIntelligenceGatewayRequest } from '../../src/core/ai/intelligenceGatewaySchemas.ts';
import {
  LearnerEpisodeSchema,
  LearnerModelUpdateSchema,
  LearningWorldIntentSchema,
  NextExperimentDecisionSchema,
  WorldActionResponseSchema,
  WorldCompilationResultSchema,
  WorldCriticResultSchema
} from '../../src/core/ai/intelligenceSchemas.ts';
import {
  COMPILER_ASSISTANT_PROMPT,
  EXPERIMENT_DIRECTOR_PROMPT,
  EXPERIMENT_INTENT_CLASSIFIER_PROMPT,
  LEARNER_MODELER_PROMPT,
  VALIDATION_REVISION_PROMPT,
  VISUAL_CRITIC_PROMPT,
  WORLD_AUTHOR_PROMPT,
  WORLD_DESIGNER_PROMPT
} from '../../src/core/ai/prompts.ts';
import { GeminiModelClient } from './GeminiModelClient.ts';
import type { GeminiClientAuthentication, InlineMediaPart } from './GeminiModelClient.ts';
import { IntentClassificationResultSchema } from '../../src/core/mastery/modificationSchema.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
export const ALLOWED_GEMINI_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite'
] as const;

type GeminiAuthenticationMode = GeminiClientAuthentication['mode'];

export type GeminiRuntimeReadiness = Readonly<{
  configured: boolean;
  authenticationMode: GeminiAuthenticationMode | 'unconfigured';
  credentialSource: 'environment' | 'cloud-run-service-account' | 'unconfigured';
}>;

let modelClient: GeminiModelClient | undefined;

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

function configuredAuthenticationMode(): GeminiAuthenticationMode | undefined {
  const configuredMode = process.env.WORLDMATICA_GEMINI_AUTH_MODE?.trim();
  if (!configuredMode) {
    return !isProductionRuntime() && process.env.GEMINI_API_KEY?.trim() ? 'api-key' : undefined;
  }
  if (configuredMode === 'api-key' || configuredMode === 'vertex-adc') return configuredMode;
  throw new Error('Worldmatica Gemini authentication is not configured: WORLDMATICA_GEMINI_AUTH_MODE must be api-key or vertex-adc');
}

function geminiAuthentication(): GeminiClientAuthentication {
  const mode = configuredAuthenticationMode();
  if (mode === 'api-key') {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) return { mode, apiKey };
    throw new Error('Worldmatica Gemini authentication is not configured: GEMINI_API_KEY is required for api-key mode');
  }
  if (mode === 'vertex-adc') {
    const project = process.env.GOOGLE_CLOUD_PROJECT?.trim();
    const location = process.env.GOOGLE_CLOUD_LOCATION?.trim();
    if (project && location) return { mode, project, location };
    throw new Error('Worldmatica Gemini authentication is not configured: GOOGLE_CLOUD_PROJECT and GOOGLE_CLOUD_LOCATION are required for vertex-adc mode');
  }
  throw new Error('Worldmatica Gemini authentication is not configured: set WORLDMATICA_GEMINI_AUTH_MODE=vertex-adc in production');
}

export function geminiRuntimeReadiness(): GeminiRuntimeReadiness {
  try {
    const authentication = geminiAuthentication();
    return authentication.mode === 'api-key'
      ? { configured: true, authenticationMode: authentication.mode, credentialSource: 'environment' }
      : { configured: true, authenticationMode: authentication.mode, credentialSource: 'cloud-run-service-account' };
  } catch {
    return { configured: false, authenticationMode: 'unconfigured', credentialSource: 'unconfigured' };
  }
}

function client(): GeminiModelClient {
  modelClient ??= new GeminiModelClient(geminiAuthentication());
  return modelClient;
}

function promptJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function mediaFromDataUrl(dataUrl: string): InlineMediaPart {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
  if (!match) throw new Error('Viewport capture must be a base64 data URL');
  return { mimeType: match[1], data: match[2] };
}

function modelFor(requested: string | undefined): string {
  const model = requested ?? DEFAULT_GEMINI_MODEL;
  if (!(ALLOWED_GEMINI_MODELS as readonly string[]).includes(model)) {
    throw new Error(`Gemini model is not allowed by the Worldmatica backend: ${model}`);
  }
  return model;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled World Intelligence operation: ${JSON.stringify(value)}`);
}

export async function executeWorldIntelligence(
  rawRequest: unknown,
  requestId: string,
  signal?: AbortSignal
) {
  const request = WorldIntelligenceGatewayRequestSchema.parse(rawRequest);
  const common = {
    operation: request.operation,
    requestId,
    traceId: request.traceId,
    model: modelFor(request.model),
    signal
  };

  switch (request.operation) {
    case 'designLearningWorld': {
      const learnerEpisode = request.input.learnerEpisode
        ? LearnerEpisodeSchema.parse(request.input.learnerEpisode)
        : undefined;
      return client().generateStructured({
        ...common,
        role: 'world-designer',
        systemInstruction: WORLD_DESIGNER_PROMPT,
        prompt: `Design a learning world from this complete context:\n${promptJson({ ...request.input, learnerEpisode })}`,
        schema: LearningWorldIntentSchema,
        temperature: 0.75,
        maxOutputTokens: 12_000
      });
    }
    case 'compileLearningWorld':
      return client().generateStructured({
        ...common,
        role: 'compiler-assistant',
        systemInstruction: COMPILER_ASSISTANT_PROMPT,
        prompt: `Compile this intent.\n\nCAPABILITY MANIFEST\n${promptJson(CAPABILITY_MANIFEST)}\n\nLEARNING WORLD INTENT\n${promptJson(request.input)}`,
        schema: WorldCompilationResultSchema,
        temperature: 0.2,
        timeoutMs: 90_000,
        maxOutputTokens: 24_000
      });
    case 'reviseAfterValidationFailure':
      return client().generateStructured({
        ...common,
        role: 'validation-reviser',
        systemInstruction: VALIDATION_REVISION_PROMPT,
        prompt: `Repair this failed compilation.\n\nCAPABILITY MANIFEST\n${promptJson(CAPABILITY_MANIFEST)}\n\nINTENT\n${promptJson(request.input.intent)}\n\nFAILED COMPILATION\n${promptJson(request.input.failedCompilation)}\n\nDETERMINISTIC FAILURES\n${promptJson(request.input.failures)}`,
        schema: WorldCompilationResultSchema,
        temperature: 0.1,
        timeoutMs: 90_000,
        maxOutputTokens: 24_000
      });
    case 'critiqueRenderedWorld':
      return client().generateStructured({
        ...common,
        role: 'visual-critic',
        systemInstruction: VISUAL_CRITIC_PROMPT,
        prompt: `Critique the attached viewport using this semantic/runtime context.\n${promptJson({
          intent: request.input.intent,
          document: request.input.document,
          validationEvidence: request.input.validationEvidence,
          recentInteractionHistory: request.input.recentInteractionHistory ?? []
        })}`,
        schema: WorldCriticResultSchema,
        temperature: 0.2,
        media: [mediaFromDataUrl(request.input.screenshotDataUrl)],
        maxOutputTokens: 8_000
      });
    case 'reviseIntentAfterVisualCritique':
      return client().generateStructured({
        ...common,
        role: 'world-designer',
        systemInstruction: WORLD_DESIGNER_PROMPT,
        prompt: `Revise the semantic intent only where needed to address this rendered-world critique. Preserve the learning goal and causal truth.\n\nCURRENT INTENT\n${promptJson(request.input.intent)}\n\nVISUAL CRITIQUE\n${promptJson(request.input.critique)}`,
        schema: LearningWorldIntentSchema,
        temperature: 0.35,
        maxOutputTokens: 12_000
      });
    case 'updateLearnerModel':
      return client().generateStructured({
        ...common,
        role: 'learner-modeler',
        systemInstruction: LEARNER_MODELER_PROMPT,
        prompt: `Update the learner model from this evidence.\n${promptJson({
          intent: LearningWorldIntentSchema.parse(request.input.intent),
          episode: LearnerEpisodeSchema.parse(request.input.episode),
          telemetrySummary: request.input.telemetrySummary
        })}`,
        schema: LearnerModelUpdateSchema,
        temperature: 0.2,
        maxOutputTokens: 6_000
      });
    case 'chooseNextExperiment':
      return client().generateStructured({
        ...common,
        role: 'experiment-director',
        systemInstruction: EXPERIMENT_DIRECTOR_PROMPT,
        prompt: `Choose the next evidence-producing experiment step.\n${promptJson(request.input)}`,
        schema: NextExperimentDecisionSchema,
        temperature: 0.35,
        maxOutputTokens: 10_000
      });
    case 'respondToWorldRequest':
      return client().generateStructured({
        ...common,
        role: 'world-author',
        systemInstruction: WORLD_AUTHOR_PROMPT,
        prompt: `Interpret the newest learner request.\n${promptJson(request.input)}`,
        schema: WorldActionResponseSchema,
        temperature: 0.2,
        maxOutputTokens: 12_000
      });
    case 'classifyExperimentIntent':
      return client().generateStructured({
        ...common,
        role: 'experiment-intent-classifier',
        systemInstruction: EXPERIMENT_INTENT_CLASSIFIER_PROMPT,
        prompt: `Classify this learner follow-up.\n${promptJson(request.input)}`,
        schema: IntentClassificationResultSchema,
        temperature: 0.1,
        maxOutputTokens: 6_000
      });
    default:
      return assertNever(request satisfies never);
  }
}

export function parseWorldIntelligenceRequest(rawRequest: unknown): WorldIntelligenceGatewayRequest {
  return WorldIntelligenceGatewayRequestSchema.parse(rawRequest);
}
