import { HealthResponse, QueuePingResponse } from '@jobfily/shared';

/** The api sits behind the web server's /api proxy (vite.config.ts). */
const API = '/api';

async function json(res: Response): Promise<unknown> {
  if (!res.ok) throw new Error(`api answered ${res.status}`);
  return res.json();
}

export async function getHealth(): Promise<HealthResponse> {
  return HealthResponse.parse(await json(await fetch(`${API}/health`)));
}

export async function pingWorker(): Promise<QueuePingResponse> {
  const res = await fetch(`${API}/queue/ping`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  return QueuePingResponse.parse(await json(res));
}
