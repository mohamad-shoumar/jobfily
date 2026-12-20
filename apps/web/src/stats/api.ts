import { OwnerStatsResponse } from '@jobfily/shared';
import { isFailure, request } from '../http';

/** The whole site's counts; null when the api does not count you as an owner (404). */
export async function getOwnerStats(): Promise<OwnerStatsResponse | null> {
  try {
    return OwnerStatsResponse.parse(await (await request('/owner/stats')).json());
  } catch (error) {
    if (isFailure(error, 'not_found')) return null;
    throw error;
  }
}
