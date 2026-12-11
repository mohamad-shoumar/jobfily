import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface AllowListEntry {
  cidrBlock: string;
  description: string;
}

export interface RenderStandIn {
  url: string;
  allowList: AllowListEntry[];
  /** Every request as "METHOD /path". */
  requests: string[];
  /** The next answers to PATCH, as status codes; each is used once, then requests work again. */
  failPatches: number[];
  /** Called after a PATCH was stored. */
  onPatched: () => void;
  close(): Promise<void>;
}

export const STAND_IN_KEY = 'rnd_stand-in-key';
export const STAND_IN_DATABASE = { id: 'dpg-abc123-a', name: 'jobfily-db' };

/**
 * The four Render API calls `tag-render` makes, answered from memory, in the shapes of Render's
 * OpenAPI file (api-docs.render.com, read 2026-12-11). Hand-written: there is no recorded real reply.
 * It also answers GET /ip with an address, the way checkip.amazonaws.com does.
 */
export async function startRenderStandIn(databaseUrl: string): Promise<RenderStandIn> {
  const standIn: RenderStandIn = {
    url: '',
    allowList: [],
    requests: [],
    failPatches: [],
    onPatched: () => {},
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const answer = (status: number, data: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(data));
      };
      const url = new URL(request.url!, 'http://localhost');
      if (url.pathname === '/ip') return void response.end('203.0.113.7\n');
      standIn.requests.push(`${request.method} ${url.pathname}`);
      if (request.headers.authorization !== `Bearer ${STAND_IN_KEY}`) {
        return answer(401, { id: 'err-1', message: 'unauthorized' });
      }
      const { id, name } = STAND_IN_DATABASE;
      const detail = () => ({ id, name, status: 'available', ipAllowList: standIn.allowList });
      const path = `${request.method} ${url.pathname}`;
      if (path === 'GET /v1/postgres') {
        const asked = url.searchParams.getAll('name');
        return answer(200, asked.includes(name) ? [{ cursor: 'c1', postgres: detail() }] : []);
      }
      if (path === `GET /v1/postgres/${id}`) return answer(200, detail());
      if (path === `GET /v1/postgres/${id}/connection-info`) {
        return answer(200, {
          password: new URL(databaseUrl).password,
          internalConnectionString: 'postgresql://internal.example/db',
          externalConnectionString: databaseUrl,
          psqlCommand: 'psql',
        });
      }
      if (path === `PATCH /v1/postgres/${id}`) {
        const failure = standIn.failPatches.shift();
        if (failure !== undefined) return answer(failure, { id: 'err-2', message: 'no' });
        standIn.allowList = (JSON.parse(body) as { ipAllowList: AllowListEntry[] }).ipAllowList;
        answer(200, detail());
        return standIn.onPatched();
      }
      return answer(404, { id: 'err-3', message: 'not found' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  standIn.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return standIn;
}
