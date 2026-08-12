const DEFAULT_LIVE_AI_TIMEOUT_MS = 45_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function requireLiveAiApiKey(): string {
  const key = import.meta.env.VITE_GEMINI_API_KEY
    || process.env.VITE_GEMINI_API_KEY
    || process.env.GEMINI_API_KEY;

  if (!key) {
    throw new Error(
      '[LIVE_AI_CONFIGURATION] Set VITE_GEMINI_API_KEY before running npm run test:live-ai. '
      + 'Live-model checks are intentionally excluded from npm test and deterministic CI.'
    );
  }

  return key;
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
