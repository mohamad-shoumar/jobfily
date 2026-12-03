import { ShortlistResponse, shortlistSearch } from '@jobfily/shared';
import type { ShortlistQueryInput } from './form';

/** A refusal from the api: one line per problem, each naming its field. */
export class ShortlistRefusal extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('; '));
  }
}

/** The api sits behind the web server's /api proxy (vite.config.ts). */
export async function getShortlist(
  query: ShortlistQueryInput & { cursor?: string },
): Promise<ShortlistResponse> {
  const res = await fetch(`/api/shortlist?${shortlistSearch(query)}`);
  const body: unknown = await res.json().catch(() => null);
  if (res.status === 400) {
    const problems = (body as { problems?: unknown } | null)?.problems;
    throw new ShortlistRefusal(Array.isArray(problems) ? problems.map(String) : ['bad request']);
  }
  if (!res.ok) throw new Error(`api answered ${res.status}`);
  return ShortlistResponse.parse(body);
}
