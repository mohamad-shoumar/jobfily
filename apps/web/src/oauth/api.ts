import { ConsentAnswer, ConsentResponse } from '@jobfily/shared';

/** The api sits behind the web server's /api proxy (vite.config.ts), on the app's own origin. */
const API = '/api';

/** The consent page's request; null when it expired, was answered, or never existed. */
export async function getConsent(requestId: string): Promise<ConsentResponse | null> {
  const res = await fetch(`${API}/oauth/requests/${encodeURIComponent(requestId)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`api answered ${res.status}`);
  return ConsentResponse.parse(await res.json());
}

/** Approve or deny: where the browser goes next (the assistant, with a code or the refusal). */
export async function answerConsent(
  requestId: string,
  answer: 'approve' | 'deny',
): Promise<string | null> {
  const res = await fetch(`${API}/oauth/requests/${encodeURIComponent(requestId)}/${answer}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`api answered ${res.status}`);
  return ConsentAnswer.parse(await res.json()).redirectTo;
}
