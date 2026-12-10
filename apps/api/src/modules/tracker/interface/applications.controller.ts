import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  type Application,
  type ApplicationsResponse,
  MoveApplication as MoveBody,
} from '@jobfily/shared';
import type { CurrentUser } from '../../identity/application/sessions.js';
import { SessionGuard, SignedIn } from '../../identity/interface/guards.js';
import { problemsOf, refused } from '../../shortlist/interface/refused.js';
import {
  ListApplications,
  MoveApplication,
  RemoveApplication,
  SaveApplication,
} from '../application/applications.js';
import { applicationResponse } from './application-response.js';

const notFound = () => new NotFoundException({ error: 'not_found' });

/**
 * The signed-in user's tracker, under /me (SessionGuard: a session, and the app's Origin on every
 * change). The user is always the session's, and a card that is not theirs answers 404 like one that
 * does not exist (data rule 7, eval 13).
 */
@Controller('me/applications')
@UseGuards(SessionGuard)
export class ApplicationsController {
  constructor(
    @Inject(ListApplications) private readonly listApplications: ListApplications,
    @Inject(SaveApplication) private readonly saveApplication: SaveApplication,
    @Inject(MoveApplication) private readonly moveApplication: MoveApplication,
    @Inject(RemoveApplication) private readonly removeApplication: RemoveApplication,
  ) {}

  @Get()
  async list(@SignedIn() user: CurrentUser): Promise<ApplicationsResponse> {
    const cards = await this.listApplications.execute(user.userId);
    return { applications: cards.map(applicationResponse) };
  }

  /**
   * Saves the job as a card and answers it; a job that already has one keeps it as it is. 409
   * `hidden` for a job the user marked "not for me".
   */
  @Put(':jobId')
  async save(@SignedIn() user: CurrentUser, @Param('jobId') jobId: string): Promise<Application> {
    const result = await this.saveApplication.execute(user.userId, jobId);
    if (result.kind === 'not_found') throw notFound();
    if (result.kind === 'hidden') throw new ConflictException({ error: 'hidden' });
    return applicationResponse(result.application);
  }

  /** Moves the card and answers it. "Applied" from here is the user's own word (`by_hand`). */
  @Patch(':jobId')
  async move(
    @SignedIn() user: CurrentUser,
    @Param('jobId') jobId: string,
    @Body() body: unknown,
  ): Promise<Application> {
    const parsed = MoveBody.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const result = await this.moveApplication.execute(user.userId, jobId, {
      ...parsed.data,
      appliedHow: 'by_hand',
    });
    if (result.kind === 'not_found') throw notFound();
    return applicationResponse(result.application);
  }

  /** Removes the card, with the answers kept for its job and its Autofill run. */
  @Delete(':jobId')
  @HttpCode(204)
  async remove(@SignedIn() user: CurrentUser, @Param('jobId') jobId: string): Promise<void> {
    if ((await this.removeApplication.execute(user.userId, jobId)) === 'not_found')
      throw notFound();
  }
}
