import { ShortlistResponse, shortlistSearch } from '@jobfily/shared';
import { request } from '../http';
import type { ShortlistQueryInput } from './form';

/** The public shortlist (GET /shortlist): never reads a session. */
export async function getShortlist(
  query: ShortlistQueryInput & { cursor?: string },
): Promise<ShortlistResponse> {
  return ShortlistResponse.parse(
    await (await request(`/shortlist?${shortlistSearch(query)}`)).json(),
  );
}
