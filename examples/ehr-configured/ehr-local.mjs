import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createEhrNavigatorHandler } from './ehr-configured-handler.mjs';

export function startEhrLocal({ projectRoot: root = process.cwd(), envFile: configuredEnv, cataloguePath, knowledge, applicationName,
  createNavigatorProjectAssistant, createNavigatorProjectDiscovery }) {
  const origin = 'https://localhost:4361';
  const projectRoot = resolve(root);
  const environment = readFileSync(resolve(projectRoot, 'src/environments/environment.local.ts'), 'utf8');
  const apiBase = new URL(environment.match(/^\s*APIEndpoint\s*:\s*['"]([^'"]+)['"]/m)?.[1]);
  if (apiBase.protocol !== 'https:' || !apiBase.pathname.endsWith('/'))
    throw new Error('EHR Navigator requires an HTTPS APIEndpoint ending in /.');
  const hostEnv = resolve(projectRoot, '.local/navigator.env');
  const navigatorEnv = resolve(projectRoot, 'src/app/navigator/.env');
  const envFile = configuredEnv || process.env.AUTO_NAVIGATOR_ENV_FILE ||
    (existsSync(hostEnv) ? hostEnv : undefined) ||
    (existsSync(navigatorEnv) ? navigatorEnv : undefined);
  const settings = envFile && existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  const deepgram = Boolean(process.env.AUTO_NAVIGATOR_DEEPGRAM_API_KEY ??
    settings.AUTO_NAVIGATOR_DEEPGRAM_API_KEY);
  const sandboxBase = process.env.AUTO_NAVIGATOR_SANDBOX_API_BASE ?? settings.AUTO_NAVIGATOR_SANDBOX_API_BASE;
  const allowSandboxDemo = Boolean(sandboxBase && new URL(sandboxBase).href === apiBase.href);
  const manualPath = knowledge?.source ?? process.env.AUTO_NAVIGATOR_MANUAL_FILE ?? settings.AUTO_NAVIGATOR_MANUAL_FILE;
  const catalogueFile = cataloguePath === false ? undefined
    : resolve(projectRoot, cataloguePath ?? 'src/app/navigator/catalogue.json');
  const catalogue = catalogueFile && existsSync(catalogueFile)
    ? JSON.parse(readFileSync(catalogueFile, 'utf8')).workflows : undefined;
  const handle = createEhrNavigatorHandler({
    apiBase, projectRoot, envFile, createNavigatorProjectAssistant, createNavigatorProjectDiscovery,
    catalogue: catalogue ?? {}, allowSandboxDemo, deepgram,
    applicationName: applicationName ?? process.env.AUTO_NAVIGATOR_APPLICATION_NAME ?? settings.AUTO_NAVIGATOR_APPLICATION_NAME,
    knowledge: manualPath ? { ...knowledge, source: resolve(projectRoot, manualPath) } : undefined,
  });

  const recent = [];
  let inFlight = 0;
  function fail(response, status, code) {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ code }));
  }

  const server = createServer(async (incoming, outgoing) => {
    const path = incoming.url;
    if (!['/api/navigator/knowledge', '/api/navigator/explain', '/api/navigator/speech',
      '/api/navigator/transcribe', '/api/navigator/demo'].includes(path)) return fail(outgoing, 404, 'NAVIGATOR_NOT_FOUND');
    if ((incoming.method === 'POST' && incoming.headers.origin !== origin) ||
        (incoming.headers.origin && incoming.headers.origin !== origin))
      return fail(outgoing, 403, 'NAVIGATOR_FORBIDDEN');
    if (!incoming.headers.authorization) return fail(outgoing, 401, 'NAVIGATOR_SIGN_IN');
    const now = Date.now();
    while (recent.length && now - recent[0] > 60000) recent.shift();
    if (recent.length >= 60 || inFlight >= 6) return fail(outgoing, 429, 'NAVIGATOR_RATE_LIMIT');
    recent.push(now);
    inFlight++;
    const controller = new AbortController();
    outgoing.once('close', () => controller.abort());
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (typeof value === 'string') headers.set(name, value);
      }
      const response = await handle(new Request(origin + path, {
        method: incoming.method,
        headers,
        signal: controller.signal,
        ...(incoming.method === 'POST' ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
      }));
      if (outgoing.destroyed) return;
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
      else outgoing.end();
    } catch {
      if (!outgoing.headersSent && !outgoing.destroyed)
        fail(outgoing, 503, 'NAVIGATOR_UNAVAILABLE');
    } finally {
      inFlight--;
    }
  });

  server.listen(4362, '127.0.0.1', () => {
    const angular = spawn(process.execPath, [
      './node_modules/@angular/cli/bin/ng', 'serve', '--configuration', 'local',
      '--ssl', 'true', '--host', 'localhost', '--port', '4361',
      '--proxy-config', fileURLToPath(new URL('./ehr-proxy.json', import.meta.url)),
    ], { cwd: projectRoot, stdio: 'inherit' });
    angular.once('exit', (code) => {
      server.close();
      process.exitCode = code ?? 0;
    });
    angular.once('error', () => {
      server.close();
      process.exitCode = 1;
    });
  });
}
