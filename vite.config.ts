import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { createWorldmaticaMiddleware } from './server/http.ts';

/**
 * Vite plugin that intercepts POST /__api/log from the client
 * and appends structured events directly to logs/chat_interactions.jsonl on localhost.
 */
function localLoggerPlugin() {
  const logDir = path.resolve(process.cwd(), 'logs');
  const logFilePath = path.join(logDir, 'chat_interactions.jsonl');

  return {
    name: 'local-logger-plugin',
    configureServer(server: any) {
      // Gemini requests are handled in Vite's Node process during development.
      // This middleware is never part of the browser module graph.
      server.middlewares.use(createWorldmaticaMiddleware());
      server.middlewares.use((req: any, res: any, next: () => void) => {
        if (req.url === '/__api/logs' && req.method === 'GET') {
          try {
            if (!fs.existsSync(logFilePath)) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify([]));
              return;
            }
            const fileContent = fs.readFileSync(logFilePath, 'utf-8');
            const lines = fileContent.split('\n').filter(line => line.trim().length > 0);
            const events = lines.map(line => {
              try {
                return JSON.parse(line);
              } catch {
                return null;
              }
            }).filter(Boolean);

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(events));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message }));
          }
        } else if (req.url === '/__api/log' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk: Buffer) => {
            body += chunk.toString();
          });
          req.on('end', () => {
            try {
              if (!fs.existsSync(logDir)) {
                fs.mkdirSync(logDir, { recursive: true });
              }
              const events = JSON.parse(body);
              const eventList = Array.isArray(events) ? events : [events];
              
              for (const event of eventList) {
                fs.appendFileSync(logFilePath, JSON.stringify(event) + '\n');
              }
              
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, count: eventList.length }));
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ error: err.message }));
            }
          });
        } else {
          next();
        }
      });
    }
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localLoggerPlugin()],
  test: {
    reporters: ['dot'],
    silent: 'passed-only',
    exclude: [
      ...configDefaults.exclude,
      'e2e/**',
      '**/*.live.test.ts',
      '**/*.live.test.tsx'
    ],
    setupFiles: ['./src/test/deterministicSetup.ts'],
    alias: {
      '@dimforge/rapier3d': '@dimforge/rapier3d-compat'
    }
  }
});
