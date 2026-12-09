import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { PlaceSearchQuery, type PlaceSearchResponse } from '@jobfily/shared';
import { SessionGuard } from '../../identity/interface/guards.js';
import { problemsOf, refused } from '../../shortlist/interface/refused.js';
import { SearchPlaces } from '../application/search-places.js';

/**
 * GET /places: city search for the onboarding's "Where do you live" step (packages/shared
 * PlaceSearchQuery). Only signed-in users search, so it sits behind SessionGuard like /me/profile.
 * It reads no user data.
 */
@Controller('places')
@UseGuards(SessionGuard)
export class PlacesController {
  constructor(@Inject(SearchPlaces) private readonly searchPlaces: SearchPlaces) {}

  @Get()
  async search(@Query() query: Record<string, unknown>): Promise<PlaceSearchResponse> {
    const parsed = PlaceSearchQuery.safeParse(query);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    return { places: await this.searchPlaces.execute(parsed.data) };
  }
}
