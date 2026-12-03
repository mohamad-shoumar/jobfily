import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { ShortlistQuery, type ShortlistResponse } from '@jobfily/shared';
import {
  GetShortlist,
  type ShortlistPage,
  ShortlistRefused,
} from '../application/get-shortlist.js';

/** A refused request: 400, with one line per problem, each naming its field. */
function refused(problems: string[]): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: problems.join('; '),
    problems,
  });
}

/**
 * GET /shortlist: the filters as query parameters (packages/shared ShortlistQuery). No role is a
 * 400 before anything is read; no date reads the last 30 days (data rule 8). It takes no user yet:
 * a later step passes the signed-in user's hidden jobs as `excludeJobIds`.
 */
@Controller('shortlist')
export class ShortlistController {
  constructor(@Inject(GetShortlist) private readonly getShortlist: GetShortlist) {}

  @Get()
  async get(@Query() query: Record<string, unknown>): Promise<ShortlistResponse> {
    const parsed = ShortlistQuery.safeParse(query);
    if (!parsed.success) {
      throw refused(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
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

function toResponse(page: ShortlistPage): ShortlistResponse {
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
