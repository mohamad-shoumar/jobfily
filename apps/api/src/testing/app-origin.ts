import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * The web server in front of the api, as in production and in apps/web/vite.config.ts: the app's
 * origin sends `/api/*` to the api with the prefix removed, and the two OAuth well-known paths to the
 * api as they are. MCP clients see exactly the URLs a user would paste (`<origin>/api/mcp`) and the
 * metadata where they look for it. Anything else (the web app's pages) is 404 here.
 */
export interface AppOrigin {
  /** e.g. http://127.0.0.1:5xxxx, to use as PUBLIC_BASE_URL. */
  origin: string;
  /** Where the api listens; set once the api is built with `origin`. */
  pointAt(apiPort: number): void;
  close(): Promise<void>;
}

export async function startAppOrigin(): Promise<AppOrigin> {
  let apiPort: number | null = null;
  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    const path =
      url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')
        ? url.slice(4) || '/'
        : url.startsWith('/.well-known/oauth-')
          ? url
          : null;
    if (path === null || apiPort === null) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not the api');
      return;
    }
    const upstream = request(
      { host: '127.0.0.1', port: apiPort, method: req.method, path, headers: req.headers },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    pointAt: (p) => {
      apiPort = p;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
