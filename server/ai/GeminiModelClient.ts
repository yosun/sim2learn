import { GoogleGenAI } from '@google/genai';
import type { Part } from '@google/genai';
import { z } from 'zod';
import { IntelligenceStageTraceSchema } from '../../src/core/ai/intelligenceSchemas.ts';
import type { IntelligenceStageTrace, ModelUsage } from '../../src/core/ai/intelligenceSchemas.ts';
import type { GeminiRole } from '../../src/core/ai/intelligenceGatewaySchemas.ts';
import { recordServerIntelligenceDiagnostic } from '../diagnostics.ts';

export type InlineMediaPart = Readonly<{
  mimeType: string;
  data: string;
}>;

export type StructuredGenerationRequest<TSchema extends z.ZodType> = Readonly<{
  operation: string;
  role: GeminiRole;
  requestId: string;
  traceId?: string;
  model: string;
  systemInstruction: string;
  prompt: string;
  schema: TSchema;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  media?: readonly InlineMediaPart[];
  signal?: AbortSignal;
}>;

export type StructuredGenerationResult<TSchema extends z.ZodType> = Readonly<{
  data: z.infer<TSchema>;
  trace: IntelligenceStageTrace;
}>;

export type GeminiClientAuthentication =
  | Readonly<{ mode: 'api-key'; apiKey: string }>
  | Readonly<{ mode: 'vertex-adc'; project: string; location: string }>;

type StructuredOutputContract = Readonly<{
  promptSchema: unknown;
  providerSchema?: unknown;
  mode: 'provider-constrained' | 'json-mode-zod-validated';
}>;

function containsSchemaKeyword(value: unknown, keyword: string): boolean {
  if (Array.isArray(value)) return value.some(item => containsSchemaKeyword(item, keyword));
  if (!value || typeof value !== 'object') return false;
  const source = value as Record<string, unknown>;
  return keyword in source || Object.values(source).some(item => containsSchemaKeyword(item, keyword));
}

export function structuredOutputContractFor(schema: z.ZodType): StructuredOutputContract {
  const promptSchema = z.toJSONSchema(schema, {
    unrepresentable: 'any',
    reused: 'inline'
  });
  const providerSchema = sanitizeSchema(promptSchema);
  const serializedProviderSchema = JSON.stringify(providerSchema);
  const hasUnion = containsSchemaKeyword(promptSchema, 'oneOf')
    || containsSchemaKeyword(promptSchema, 'anyOf');

  // Gemini's structured-output subset accepts ordinary object contracts, but
  // deeply nested discriminated unions can be rejected as INVALID_ARGUMENT.
  // Keep those canonical contracts in the prompt and validate them with Zod on
  // the server rather than weakening them to fit the provider schema subset.
  if (!hasUnion && serializedProviderSchema.length <= 20_000) {
    return { promptSchema, providerSchema, mode: 'provider-constrained' };
  }
  return { promptSchema, mode: 'json-mode-zod-validated' };
}

function sanitizeSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeSchema);
  if (!value || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  const allowed = new Set([
    '$id', '$defs', '$ref', '$anchor', 'type', 'format', 'title', 'description',
    'enum', 'items', 'prefixItems', 'minItems', 'maxItems', 'minimum', 'maximum',
    'anyOf', 'oneOf', 'properties', 'additionalProperties', 'required', 'propertyOrdering'
  ]);
  for (const [key, item] of Object.entries(source)) {
    if (key === '$schema') continue;
    if (key === 'const') {
      output.enum = [item];
      continue;
    }
    if (!allowed.has(key)) continue;
    if (key === 'oneOf') {
      output.anyOf = sanitizeSchema(item);
      continue;
    }
    if ((key === 'properties' || key === '$defs') && item && typeof item === 'object' && !Array.isArray(item)) {
      output[key] = Object.fromEntries(
        Object.entries(item as Record<string, unknown>).map(([name, schema]) => [name, sanitizeSchema(schema)])
      );
      continue;
    }
    output[key] = sanitizeSchema(item);
  }
  return output;
}

function parseJsonText(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

function usageFrom(response: Readonly<{
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
    cachedContentTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}>, model: string): ModelUsage | undefined {
  const usage = response.usageMetadata;
  if (!usage) return undefined;
  const promptTokens = usage.promptTokenCount;
  const outputTokens = usage.candidatesTokenCount;
  const thoughtsTokens = usage.thoughtsTokenCount;
  const cachedPromptTokens = usage.cachedContentTokenCount;
  const pricing = model === 'gemini-3.6-flash'
    ? { inputPerMillion: 1.5, cachedInputPerMillion: 0.15, outputPerMillion: 7.5 }
    : undefined;
  const estimatedCostUsd = pricing && (promptTokens !== undefined || outputTokens !== undefined)
    ? (
        Math.max(0, (promptTokens ?? 0) - (cachedPromptTokens ?? 0)) * pricing.inputPerMillion
        + (cachedPromptTokens ?? 0) * pricing.cachedInputPerMillion
        + ((outputTokens ?? 0) + (thoughtsTokens ?? 0)) * pricing.outputPerMillion
      ) / 1_000_000
    : undefined;
  return {
    promptTokens,
    outputTokens,
    totalTokens: usage.totalTokenCount,
    cachedPromptTokens,
    thoughtsTokens,
    estimatedCostUsd
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shouldRetry(error: unknown): boolean {
  if (error instanceof z.ZodError || error instanceof SyntaxError) return true;
  const message = errorMessage(error).toLowerCase();
  return message.includes('429')
    || message.includes('500')
    || message.includes('502')
    || message.includes('503')
    || message.includes('504')
    || message.includes('network')
    || message.includes('fetch')
    || message.includes('timeout')
    || message.includes('aborted');
}

function imageEvidence(media: readonly InlineMediaPart[] | undefined): IntelligenceStageTrace['imageInput'] {
  const image = media?.find(part => part.mimeType.startsWith('image/'));
  return {
    present: Boolean(image),
    ...(image ? {
      mimeType: image.mimeType,
      encodedBytes: Math.floor(image.data.length * 3 / 4)
    } : {})
  };
}

export class GeminiModelClient {
  private readonly client: GoogleGenAI;

  public constructor(authentication: GeminiClientAuthentication) {
    switch (authentication.mode) {
      case 'api-key':
        if (!authentication.apiKey.trim()) throw new Error('GEMINI_API_KEY is required in api-key mode');
        this.client = new GoogleGenAI({ apiKey: authentication.apiKey });
        return;
      case 'vertex-adc':
        this.client = new GoogleGenAI({
          vertexai: true,
          project: authentication.project,
          location: authentication.location
        });
        return;
    }
  }

  public async generateStructured<TSchema extends z.ZodType>(
    request: StructuredGenerationRequest<TSchema>
  ): Promise<StructuredGenerationResult<TSchema>> {
    const maxAttempts = Math.max(1, Math.min(3, request.maxAttempts ?? 2));
    const outputContract = structuredOutputContractFor(request.schema);
    const outputContractText = JSON.stringify(outputContract.promptSchema);
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const startedAt = new Date().toISOString();
      const started = performance.now();
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(new Error(`${request.operation} timed out`)),
        request.timeoutMs ?? 45_000
      );
      const abortFromCaller = () => controller.abort(request.signal?.reason);
      request.signal?.addEventListener('abort', abortFromCaller, { once: true });

      try {
        const repairInstruction = attempt > 1 && lastError
          ? `\n\nYour prior response failed strict validation. Correct it without changing the requested semantics. Validation error: ${errorMessage(lastError).slice(0, 2_000)}`
          : '';
        const parts: Part[] = [{
          text: `${request.prompt}\n\nOUTPUT CONTRACT\nReturn only JSON that validates against this schema:\n${outputContractText}${repairInstruction}`
        }];
        for (const media of request.media ?? []) {
          parts.push({ inlineData: { mimeType: media.mimeType, data: media.data } });
        }
        const response = await this.client.models.generateContent({
          model: request.model,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: request.systemInstruction,
            maxOutputTokens: request.maxOutputTokens ?? 16_384,
            responseMimeType: 'application/json',
            ...(outputContract.providerSchema
              ? { responseJsonSchema: outputContract.providerSchema }
              : {}),
            abortSignal: controller.signal
          }
        });
        if (!response.text) throw new Error(`${request.operation} returned no text`);
        const data = request.schema.parse(parseJsonText(response.text));
        const trace = IntelligenceStageTraceSchema.parse({
          operation: request.operation,
          role: request.role,
          requestType: request.media?.length ? 'structured-multimodal' : 'structured-text',
          requestId: request.requestId,
          model: request.model,
          startedAt,
          latencyMs: performance.now() - started,
          attempt,
          status: 'success',
          responseReceived: true,
          imageInput: imageEvidence(request.media),
          inputSummary: request.prompt.slice(0, 500),
          output: data,
          usage: usageFrom(response, request.model)
        });
        recordServerIntelligenceDiagnostic({ traceId: request.traceId, trace });
        console.info(JSON.stringify({
          event: 'gemini.operation.success',
          requestId: request.requestId,
          traceId: request.traceId,
          role: request.role,
          operation: request.operation,
          requestType: trace.requestType,
          imageInput: trace.imageInput,
          structuredOutputMode: outputContract.mode,
          latencyMs: Math.round(trace.latencyMs),
          usage: trace.usage
        }));
        return { data, trace };
      } catch (error) {
        lastError = error;
        const trace = IntelligenceStageTraceSchema.parse({
          operation: request.operation,
          role: request.role,
          requestType: request.media?.length ? 'structured-multimodal' : 'structured-text',
          requestId: request.requestId,
          model: request.model,
          startedAt,
          latencyMs: performance.now() - started,
          attempt,
          status: 'error',
          responseReceived: false,
          imageInput: imageEvidence(request.media),
          inputSummary: request.prompt.slice(0, 500),
          error: errorMessage(error)
        });
        recordServerIntelligenceDiagnostic({ traceId: request.traceId, trace });
        console.warn(JSON.stringify({
          event: 'gemini.operation.error',
          requestId: request.requestId,
          traceId: request.traceId,
          role: request.role,
          operation: request.operation,
          attempt,
          structuredOutputMode: outputContract.mode,
          error: trace.error
        }));
        if (attempt >= maxAttempts || request.signal?.aborted || !shouldRetry(error)) break;
        await new Promise(resolve => setTimeout(resolve, 250 * attempt));
      } finally {
        clearTimeout(timeout);
        request.signal?.removeEventListener('abort', abortFromCaller);
      }
    }

    throw new Error(`${request.operation} failed: ${errorMessage(lastError)}`);
  }
}
