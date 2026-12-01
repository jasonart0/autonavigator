import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { bundleFixture } from './bundle.mjs';

const port = Number(process.env.NAVIGATOR_PREVIEW_PORT || '4310');
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
  throw new Error('NAVIGATOR_PREVIEW_PORT must be a port number from 1 to 65535.');
}

const page = readFileSync(new URL('./interactive.html', import.meta.url));
const bundle = await bundleFixture(new URL('./interactive.ts', import.meta.url));
const routes = new Map([
  ['/', ['text/html; charset=utf-8', page]],
  ['/bundle.js', ['text/javascript; charset=utf-8', bundle]],
]);

const server = createServer((request, response) => {
  const asset = request.method === 'GET' && routes.get(request.url);
  if (!asset) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': asset[0], 'Cache-Control': 'no-store' }).end(asset[1]);
});
server.listen(port, '127.0.0.1', () =>
  console.log(`Auto Navigator preview: http://127.0.0.1:${port}`),
);
