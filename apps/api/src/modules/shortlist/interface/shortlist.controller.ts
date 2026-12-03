import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ShortlistQuery, type ShortlistResponse } from '@jobfily/shared';
import {
  GetShortlist,
  type ShortlistPage,
  ShortlistRefused,
} from '../application/get-shortlist.js';
import { problemsOf, refused } from './refused.js';

/**
 * GET /shortlist: the public catalog search, the filters as query parameters (packages/shared
 * ShortlistQuery). No role is a 400 before anything is read; no date reads the last 30 days (data
 * rule 8). It never reads a session: a signed-in user's saved filters and hidden jobs apply only on
 * GET /me/shortlist (MyShortlistController), so this route can never take one user's data.
 */
@Controller('shortlist')
export class ShortlistController {
  constructor(@Inject(GetShortlist) private readonly getShortlist: GetShortlist) {}

  @Get()
  async get(@Query() query: Record<string, unknown>): Promise<ShortlistResponse> {
    const parsed = ShortlistQuery.safeParse(query);
    if (!parsed.success) {
      throw refused(problemsOf(parsed.error.issues));
    }
    const { cursor, limit, ...filters } = parsed.data;
    try {
      return toResponse(
        await this.getShortlist.execute({ filters, cursor: cursor ?? null, limit }),
      );
    } catch (error) {
      if (error instanceof ShortlistRefused) throw refused(error.problems);
      throw error;
    }
  }
}

export function toResponse(page: ShortlistPage): ShortlistResponse {
  return {
    jobs: page.jobs.map((job) => ({
      ...job,
      listedAt: job.listedAt.toISOString(),
      postedAt: job.postedAt?.toISOString() ?? null,
    })),
    nextCursor: page.nextCursor,
    postedWithinDays: page.postedWithinDays,
  };
}
