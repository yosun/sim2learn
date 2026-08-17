import { z } from 'zod';
import {
  WorldIntelligenceGatewayErrorSchema,
  WorldIntelligenceGatewayRequest,
  WorldIntelligenceGatewayResponseSchema,
  WorldIntelligenceGatewayStatus,
  WorldIntelligenceGatewayStatusSchema
} from './intelligenceGatewaySchemas';
import { IntelligenceStageTrace } from './intelligenceSchemas';

type GatewayClientOptions = Readonly<{
  signal?: AbortSignal;
  onTrace?: (trace: IntelligenceStageTrace) => void;
  timeoutMs?: number;
}>;

function backendUrl(path: string): string {
  const configured = (globalThis as typeof globalThis & {
    __WORLDMATICA_BACKEND_URL__?: string;
  }).__WORLDMATICA_BACKEND_URL__;
  return configured ? `${configured.replace(/\/$/, '')}${path}` : path;
}

export class WorldIntelligenceGatewayError extends Error {
  public readonly code: string;
  public readonly requestId?: string;

  public constructor(code: string, message: string, requestId?: string) {
    super(`${code}: ${message}`);
    this.name = 'WorldIntelligenceGatewayError';
    this.code = code;
    this.requestId = requestId;
  }
}

async function responseError(response: Response): Promise<WorldIntelligenceGatewayError> {
  const body = await response.json().catch(() => undefined);
  const parsed = WorldIntelligenceGatewayErrorSchema.safeParse(body);
  if (parsed.success) {
    return new WorldIntelligenceGatewayError(
      parsed.data.error.code,
      parsed.data.error.message,
      parsed.data.error.requestId
    );
  }
  return new WorldIntelligenceGatewayError(
    `HTTP_${response.status}`,
    `Worldmatica backend returned HTTP ${response.status}`
  );
}

export class WorldIntelligenceGatewayClient {
  public static async status(signal?: AbortSignal): Promise<WorldIntelligenceGatewayStatus> {
    const response = await fetch(backendUrl('/api/world-intelligence/status'), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal
    });
    if (!response.ok) throw await responseError(response);
    return WorldIntelligenceGatewayStatusSchema.parse(await response.json());
  }

  public static async request<TSchema extends z.ZodType>(
    request: WorldIntelligenceGatewayRequest,
    outputSchema: TSchema,
    options: GatewayClientOptions = {}
  ): Promise<z.infer<TSchema>> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(new Error(`${request.operation} backend request timed out`)),
      options.timeoutMs ?? 105_000
    );
    const abortFromCaller = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });

    try {
      const response = await fetch(backendUrl('/api/world-intelligence'), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(request),
        signal: controller.signal
      });
      if (!response.ok) throw await responseError(response);
      const envelope = WorldIntelligenceGatewayResponseSchema.parse(await response.json());
      options.onTrace?.(envelope.trace);
      return outputSchema.parse(envelope.data);
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abortFromCaller);
    }
  }
}
