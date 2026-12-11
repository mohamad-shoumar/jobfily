import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  DEFAULT_PAGE_SIZE,
  type HiddenJobsResponse,
  type MyShortlistResponse,
  SavedFilters,
  type SavedFiltersResponse,
  ShortlistOverrides,
} from '@jobfily/shared';
import type { CurrentUser } from '../../identity/application/sessions.js';
import { SessionGuard, SignedIn } from '../../identity/interface/guards.js';
import { ShortlistRefused } from '../application/get-shortlist.js';
import {
  GetMyShortlist,
  GetSavedFilters,
  HideJob,
  ListHiddenJobs,
  SaveFilters,
  UnhideJob,
} from '../application/my-shortlist.js';
import type { StoredFilters } from '../application/ports/saved-filters.js';
import { StandingOfJobs } from '../../tracker/application/applications.js';
import { problemsOf, refused } from './refused.js';
import { toResponse } from './shortlist.controller.js';

const notFound = () => new NotFoundException({ error: 'not_found' });

function filtersResponse(stored: StoredFilters): SavedFiltersResponse {
  return { ...stored.filters, updatedAt: stored.updatedAt.toISOString() };
}

/** Runs a use case, turning its refusal into a 400 naming each field. */
async function orRefused<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ShortlistRefused) throw refused(error.problems);
    throw error;
  }
}

/**
 * The signed-in user's shortlist things, under /me (SessionGuard: a session, and the app's Origin on
 * every change). The user is always the session's, never an id from the path, query or body, and a
 * row that is not theirs answers 404 like one that does not exist, never 403 (data rule 7, eval 13).
 */
@Controller('me')
@UseGuards(SessionGuard)
export class MyShortlistController {
  constructor(
    @Inject(GetSavedFilters) private readonly getSavedFilters: GetSavedFilters,
    @Inject(SaveFilters) private readonly saveFilters: SaveFilters,
    @Inject(GetMyShortlist) private readonly getMyShortlist: GetMyShortlist,
    @Inject(HideJob) private readonly hideJob: HideJob,
    @Inject(UnhideJob) private readonly unhideJob: UnhideJob,
    @Inject(ListHiddenJobs) private readonly listHiddenJobs: ListHiddenJobs,
    @Inject(StandingOfJobs) private readonly standingOfJobs: StandingOfJobs,
  ) {}

  /** The saved filters; 404 when none are saved yet (the web app then shows onboarding). */
  @Get('filters')
  async filters(@SignedIn() user: CurrentUser): Promise<SavedFiltersResponse> {
    const stored = await this.getSavedFilters.execute(user.userId);
    if (!stored) throw notFound();
    return filtersResponse(stored);
  }

  /** Saves the user's one set of filters (packages/shared SavedFilters), replacing any before. */
  @Put('filters')
  async save(@SignedIn() user: CurrentUser, @Body() body: unknown): Promise<SavedFiltersResponse> {
    const parsed = SavedFilters.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    return filtersResponse(
      await orRefused(() => this.saveFilters.execute(user.userId, parsed.data)),
    );
  }

  /**
   * The user's shortlist: the saved filters, each replaced for this request by a filter the query
   * names (the same parameters as GET /shortlist), and never a job they hid. A job with a card on
   * their tracker says its stage, and how many answers the card holds.
   */
  @Get('shortlist')
  async shortlist(
    @SignedIn() user: CurrentUser,
    @Query() query: Record<string, unknown>,
  ): Promise<MyShortlistResponse> {
    const parsed = ShortlistOverrides.safeParse(query);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const { cursor, limit, ...overrides } = parsed.data;
    const mine = await orRefused(() =>
      this.getMyShortlist.execute(user.userId, {
        overrides,
        cursor: cursor ?? null,
        limit: limit ?? DEFAULT_PAGE_SIZE,
      }),
    );
    const page = toResponse(mine.page);
    const standing = await this.standingOfJobs.execute(
      user.userId,
      page.jobs.map((job) => job.id),
    );
    return {
      ...page,
      jobs: page.jobs.map((job) => ({ ...job, ...standing.get(job.id) })),
      filters: mine.filters,
      retiredSkills: mine.retiredSkills,
    };
  }

  /**
   * "Not for me": the job never shows on this user's shortlist again, until they undo it. It takes
   * no fields (the web app sends `{}`); the body is not read, so a field an older client still sends
   * (a reason, a note) is ignored. Hiding a job already hidden keeps when it was first hidden. Its
   * card on the tracker goes too while it is only saved; one past saved stays.
   */
  @Post('jobs/:id/hide')
  @HttpCode(204)
  async hide(@SignedIn() user: CurrentUser, @Param('id') id: string): Promise<void> {
    if ((await this.hideJob.execute(user.userId, id)) === 'not_found') throw notFound();
  }

  /** Undo "not for me". A job this user did not hide is 404, whoever else hid it. */
  @Delete('jobs/:id/hide')
  @HttpCode(204)
  async unhide(@SignedIn() user: CurrentUser, @Param('id') id: string): Promise<void> {
    if ((await this.unhideJob.execute(user.userId, id)) === 'not_found') throw notFound();
  }

  /** The jobs this user hid, newest first. */
  @Get('jobs/hidden')
  async hidden(@SignedIn() user: CurrentUser): Promise<HiddenJobsResponse> {
    const jobs = await this.listHiddenJobs.execute(user.userId);
    return {
      jobs: jobs.map((j) => ({
        id: j.jobId,
        title: j.title,
        company: j.company,
        hiddenAt: j.hiddenAt.toISOString(),
      })),
    };
  }
}
