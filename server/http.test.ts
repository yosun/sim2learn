// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { handleWorldmaticaRequest } from './http';

let server: Server | undefined;
const originalGeminiKey = process.env.GEMINI_API_KEY;

afterEach(async () => {
  if (server) await new Promise<void>((resolve, reject) => server?.close(error => error ? reject(error) : resolve()));
  server = undefined;
  if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalGeminiKey;
});

describe('Worldmatica server credential boundary', () => {
  it('reports backend readiness without exposing the server secret', async () => {
    const serverOnlySecret = 'server-only-test-secret-that-must-never-cross-the-boundary';
    process.env.GEMINI_API_KEY = serverOnlySecret;
    server = createServer((request, response) => {
      void handleWorldmaticaRequest(request, response);
    });
    await new Promise<void>((resolve, reject) => {
      server?.once('error', reject);
      server?.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${address.port}/api/world-intelligence/status`);
    const rawBody = await response.text();
    const body = JSON.parse(rawBody);

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      configured: true,
      transport: 'worldmatica-backend',
      secretSource: 'environment'
    });
    expect(rawBody).not.toContain(serverOnlySecret);
    expect(rawBody).not.toContain('apiKey');
  });
});
