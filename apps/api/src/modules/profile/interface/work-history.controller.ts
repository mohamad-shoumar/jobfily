import { Body, Controller, Get, Inject, Put, UseGuards } from '@nestjs/common';
import { WorkHistory, type WorkHistoryResponse } from '@jobfily/shared';
import type { CurrentUser } from '../../identity/application/sessions.js';
import { SessionGuard, SignedIn } from '../../identity/interface/guards.js';
import { problemsOf, refused } from '../../shortlist/interface/refused.js';
import {
  GetWorkHistory,
  SaveWorkHistory,
  type WorkHistoryView,
} from '../application/work-history.js';

const response = ({ work, education, updatedAt }: WorkHistoryView): WorkHistoryResponse => ({
  work,
  education,
  updatedAt: updatedAt?.toISOString() ?? null,
});

/**
 * The signed-in user's jobs and schools, under /me (SessionGuard: a session, and the app's Origin on
 * every change). The user is always the session's, never an id from the request (data rule 7).
 */
@Controller('me/work-history')
@UseGuards(SessionGuard)
export class WorkHistoryController {
  constructor(
    @Inject(GetWorkHistory) private readonly getWorkHistory: GetWorkHistory,
    @Inject(SaveWorkHistory) private readonly saveWorkHistory: SaveWorkHistory,
  ) {}

  /** The history; two empty lists when nothing was saved. */
  @Get()
  async read(@SignedIn() user: CurrentUser): Promise<WorkHistoryResponse> {
    return response(await this.getWorkHistory.execute(user.userId));
  }

  /** Replaces the whole history (packages/shared WorkHistory); 400 naming each bad field. */
  @Put()
  async save(@SignedIn() user: CurrentUser, @Body() body: unknown): Promise<WorkHistoryResponse> {
    const parsed = WorkHistory.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const saved = await this.saveWorkHistory.execute(user.userId, parsed.data);
    if ('refused' in saved) throw refused(saved.refused);
    return response(saved);
  }
}
