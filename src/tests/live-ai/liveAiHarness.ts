import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { handleWorldmaticaRequest } from '../../../server/http';

const DEFAULT_LIVE_AI_TIMEOUT_MS = 45_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function requireLiveAiApiKey(): string {
  const key = process.env.GEMINI_API_KEY;

  if (!key) {
    throw new Error(
      '[LIVE_AI_CONFIGURATION] Set the server-only GEMINI_API_KEY before running npm run test:live-ai. '
      + 'Never use a VITE_ key; live-model checks are intentionally excluded from npm test and deterministic CI.'
    );
  }

  return key;
}

export async function startLiveAiBackend(): Promise<() => Promise<void>> {
  requireLiveAiApiKey();
  const server: Server = createServer((request, response) => {
    void handleWorldmaticaRequest(request, response).catch(error => {
      response.statusCode = 500;
      response.end(error instanceof Error ? error.message : String(error));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  (globalThis as typeof globalThis & { __WORLDMATICA_BACKEND_URL__?: string })
    .__WORLDMATICA_BACKEND_URL__ = `http://127.0.0.1:${address.port}`;
  return async () => {
    delete (globalThis as typeof globalThis & { __WORLDMATICA_BACKEND_URL__?: string })
      .__WORLDMATICA_BACKEND_URL__;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  };
}

export function assertLiveModelWasUsed(response: {
  usedFallback?: boolean;
  connectivityError?: { message?: string; technicalDetails?: string };
}): void {
  if (response.connectivityError) {
    throw new Error(
      `[LIVE_AI_NETWORK_OR_PROVIDER] Gemini was unavailable and the product used its local fallback. ${response.connectivityError.message ?? ''} ${response.connectivityError.technicalDetails ?? ''}`.trim()
    );
  }
  if (response.usedFallback) {
    throw new Error('[LIVE_AI_MODEL_FALLBACK] The live request returned through the local fallback instead of Gemini.');
  }
}

export async function runLiveAiCheck<T>(
  label: string,
  check: () => Promise<T>,
  timeoutMs = DEFAULT_LIVE_AI_TIMEOUT_MS
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`[LIVE_AI_TIMEOUT] ${label} exceeded ${timeoutMs} ms. Model latency is not a deterministic core regression.`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([check(), timeout]);
  } catch (error) {
    const message = errorMessage(error);
    if (message.startsWith('[LIVE_AI_')) throw error;

    const looksLikeNetworkFailure = /fetch|network|socket|ECONN|ENOTFOUND|ETIMEDOUT|429|5\d\d|quota|provider/i.test(message);
    const category = looksLikeNetworkFailure ? 'NETWORK_OR_PROVIDER' : 'MODEL_RESPONSE_NONDETERMINISM';
    throw new Error(
      `[LIVE_AI_${category}] ${label} failed: ${message}. `
      + 'This opt-in check exercises an external model; deterministic fixture contracts remain in the default suite.',
      { cause: error }
    );
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
