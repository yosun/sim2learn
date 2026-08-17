import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { readServerIntelligenceDiagnostics } from './diagnostics.ts';
import {
  ALLOWED_GEMINI_MODELS,
  executeWorldIntelligence,
  geminiRuntimeReadiness
} from './ai/executeWorldIntelligence.ts';

const MAX_REQUEST_BYTES = 30 * 1024 * 1024;
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ROOT = path.join(PROJECT_ROOT, 'dist');
const LOG_DIR = path.join(PROJECT_ROOT, 'logs');
const CLIENT_LOG_PATH = path.join(LOG_DIR, 'chat_interactions.jsonl');

type RateLimitWindow = { startedAt: number; count: number };
type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

const clientGatewayWindows = new Map<string, RateLimitWindow>();
let globalGatewayWindow: RateLimitWindow | undefined;

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

function positiveIntegerEnvironment(name: string, fallback: number, maximum: number): number {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isInteger(value) && value > 0 && value <= maximum ? value : fallback;
}

function gatewayRateLimitWindowMs(): number {
  return positiveIntegerEnvironment('WORLDMATICA_RATE_LIMIT_WINDOW_MS', 600_000, 3_600_000);
}

function gatewayRateLimitPerClient(): number {
  return positiveIntegerEnvironment('WORLDMATICA_RATE_LIMIT_PER_CLIENT', 12, 100);
}

function gatewayRateLimitGlobal(): number {
  return positiveIntegerEnvironment('WORLDMATICA_RATE_LIMIT_GLOBAL', 60, 1_000);
}

function clientIdentity(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return value?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
}

function activeWindow(previous: RateLimitWindow | undefined, now: number, windowMs: number): RateLimitWindow {
  return !previous || now - previous.startedAt >= windowMs
    ? { startedAt: now, count: 0 }
    : previous;
}

function consumeGatewayQuota(req: IncomingMessage): RateLimitDecision {
  if (!isProductionRuntime()) return { allowed: true };

  const now = Date.now();
  const windowMs = gatewayRateLimitWindowMs();
  if (clientGatewayWindows.size > 10_000) {
    for (const [identity, window] of clientGatewayWindows) {
      if (now - window.startedAt >= windowMs) clientGatewayWindows.delete(identity);
    }
  }

  globalGatewayWindow = activeWindow(globalGatewayWindow, now, windowMs);
  const identity = clientIdentity(req);
  const clientWindow = activeWindow(clientGatewayWindows.get(identity), now, windowMs);
  clientGatewayWindows.set(identity, clientWindow);

  const retryAfterSeconds = Math.max(1, Math.ceil((clientWindow.startedAt + windowMs - now) / 1_000));
  if (globalGatewayWindow.count >= gatewayRateLimitGlobal() || clientWindow.count >= gatewayRateLimitPerClient()) {
    return { allowed: false, retryAfterSeconds };
  }

  globalGatewayWindow.count += 1;
  clientWindow.count += 1;
  return { allowed: true };
}

function isProductionSensitiveRoute(pathname: string): boolean {
  return isProductionRuntime() && (
    pathname === '/api/world-intelligence/diagnostics'
    || pathname === '/__api/log'
    || pathname === '/__api/logs'
  );
}

function loadLocalServerEnvironment(): void {
  if (isProductionRuntime() || process.env.GEMINI_API_KEY) return;
  const envPath = path.join(PROJECT_ROOT, '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^GEMINI_API_KEY=(.*)$/);
    if (!match) continue;
    const value = match[1].trim().replace(/^(['"])(.*)\1$/, '$2');
    if (value) process.env.GEMINI_API_KEY = value;
  }
}

loadLocalServerEnvironment();

function json(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function errorResponse(error: unknown, requestId: string): { status: number; body: unknown } {
  if (error instanceof ZodError) {
    return {
      status: 400,
      body: { error: { code: 'INVALID_WORLD_INTELLIGENCE_REQUEST', message: error.message, requestId } }
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  const unconfigured = message.includes('Worldmatica Gemini authentication is not configured');
  return {
    status: unconfigured ? 503 : 502,
    body: {
      error: {
        code: unconfigured ? 'GEMINI_BACKEND_UNCONFIGURED' : 'GEMINI_OPERATION_FAILED',
        message,
        requestId
      }
    }
  };
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let byteLength = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteLength += buffer.byteLength;
    if (byteLength > MAX_REQUEST_BYTES) throw new Error('World Intelligence request exceeds 30 MiB');
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function mimeType(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case '.html': return 'text/html; charset=utf-8';
    case '.js': return 'text/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.svg': return 'image/svg+xml';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.woff2': return 'font/woff2';
    default: return 'application/octet-stream';
  }
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const requestPath = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  const relativePath = requestPath === '/' ? 'index.html' : requestPath.replace(/^\/+/, '');
  let filePath = path.resolve(DIST_ROOT, relativePath);
  if (!filePath.startsWith(`${DIST_ROOT}${path.sep}`) && filePath !== path.join(DIST_ROOT, 'index.html')) {
    json(res, 400, { error: { code: 'INVALID_PATH', message: 'Invalid static path' } });
    return;
  }
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    filePath = path.join(DIST_ROOT, 'index.html');
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', mimeType(filePath));
  createReadStream(filePath).pipe(res);
}

export async function handleWorldmaticaRequest(
  req: IncomingMessage,
  res: ServerResponse,
  next?: () => void
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');

  if (isProductionSensitiveRoute(url.pathname)) {
    json(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/world-intelligence/status') {
    const readiness = geminiRuntimeReadiness();
    json(res, 200, {
      configured: readiness.configured,
      transport: 'worldmatica-backend',
      authenticationMode: readiness.authenticationMode,
      secretSource: readiness.credentialSource,
      allowedModels: ALLOWED_GEMINI_MODELS
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/world-intelligence/diagnostics') {
    json(res, 200, readServerIntelligenceDiagnostics(url.searchParams.get('traceId') ?? undefined));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/world-intelligence') {
    const requestId = crypto.randomUUID();
    try {
      if (!req.headers['content-type']?.startsWith('application/json')) {
        json(res, 415, { error: { code: 'JSON_REQUIRED', message: 'Content-Type must be application/json', requestId } });
        return;
      }
      const quota = consumeGatewayQuota(req);
      if (!quota.allowed) {
        res.setHeader('Retry-After', String(quota.retryAfterSeconds));
        json(res, 429, {
          error: {
            code: 'WORLD_INTELLIGENCE_RATE_LIMITED',
            message: 'The Worldmatica AI request budget is temporarily exhausted. Please try again shortly.',
            requestId
          }
        });
        return;
      }
      const result = await executeWorldIntelligence(await readJsonBody(req), requestId);
      json(res, 200, { requestId, data: result.data, trace: result.trace });
    } catch (error) {
      const response = errorResponse(error, requestId);
      json(res, response.status, response.body);
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/__api/log') {
    try {
      const body = await readJsonBody(req);
      const events = Array.isArray(body) ? body : [body];
      await mkdir(LOG_DIR, { recursive: true });
      await appendFile(CLIENT_LOG_PATH, `${events.map(event => JSON.stringify(event)).join('\n')}\n`);
      json(res, 200, { success: true, count: events.length });
    } catch (error) {
      json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/__api/logs') {
    try {
      const content = await readFile(CLIENT_LOG_PATH, 'utf8');
      json(res, 200, content.split('\n').filter(Boolean).map(line => JSON.parse(line)));
    } catch {
      json(res, 200, []);
    }
    return;
  }

  if (next) {
    next();
    return;
  }
  await serveStatic(req, res);
}

export function createWorldmaticaMiddleware() {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    void handleWorldmaticaRequest(req, res, next).catch(error => {
      json(res, 500, { error: { code: 'WORLDMATICA_BACKEND_ERROR', message: String(error) } });
    });
  };
}
