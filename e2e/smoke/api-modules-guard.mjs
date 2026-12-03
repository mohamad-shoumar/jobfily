// Loaded with `node --import` into the worker by the smoke test only (deploy/compose.smoke.yml). It
// refuses to load any of the api's own modules, so a worker that still becomes healthy never loaded
// them (ADR 001), and it lists every module the process did load, so the smoke test can check the
// guard was really in place.
import { appendFileSync, mkdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { basename } from 'node:path';

/**
 * The api's modules and the packages only the api uses (HTTP server, MCP SDK). Platform's two
 * controllers are not listed: platform.module.ts holds the api's and the worker's wiring in one file,
 * so the worker imports health.controller.js and queue.controller.js but never mounts them.
 */
export const API_ONLY = [
  /\/dist\/main\.api\.js$/,
  /\/dist\/bootstrap\.js$/,
  /\/dist\/api\.module\.js$/,
  /\/dist\/modules\/(?!platform\/)[^/]+\/interface\/[^/]+\.controller\.js$/,
  /\/dist\/modules\/mcp\//,
  /\/dist\/modules\/identity\//,
  /\/node_modules\/@modelcontextprotocol\//,
  /\/node_modules\/@nestjs\/platform-express\//,
  /\/node_modules\/express\//,
];

const dir = process.env.MODULE_LIST_DIR ?? '/tmp/loaded-modules';
mkdirSync(dir, { recursive: true });
const list = `${dir}/${basename(process.argv[1] ?? 'eval')}.txt`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    if (API_ONLY.some((pattern) => pattern.test(result.url))) {
      appendFileSync(list, `REFUSED ${result.url}\n`);
      throw new Error(`api-modules-guard: this process must not load ${result.url}`);
    }
    appendFileSync(list, `${result.url}\n`);
    return result;
  },
});
