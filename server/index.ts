import { createServer } from 'node:http';
import { handleWorldmaticaRequest } from './http.ts';

const port = Number.parseInt(process.env.PORT ?? '8080', 10);
const host = process.env.HOST ?? '0.0.0.0';

const server = createServer((request, response) => {
  void handleWorldmaticaRequest(request, response).catch(error => {
    response.statusCode = 500;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(JSON.stringify({
      error: { code: 'WORLDMATICA_BACKEND_ERROR', message: error instanceof Error ? error.message : String(error) }
    }));
  });
});

server.listen(port, host, () => {
  console.info(`Worldmatica backend listening on http://${host}:${port}`);
});
