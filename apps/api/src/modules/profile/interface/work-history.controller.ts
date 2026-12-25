import { Body, ConflictException, Controller, Get, Inject, Put, UseGuards } from '@nestjs/common';
import { ReplaceWorkHistory, type WorkHistoryResponse } from '@jobfily/shared';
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

  /**
   * Replaces the whole history (packages/shared ReplaceWorkHistory); 400 naming each bad field, 409
   * `changed` when another save came after the one `basedOn` names.
   */
  @Put()
  async save(@SignedIn() user: CurrentUser, @Body() body: unknown): Promise<WorkHistoryResponse> {
    const parsed = ReplaceWorkHistory.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const { basedOn, ...history } = parsed.data;
    const from = basedOn == null ? basedOn : new Date(basedOn);
    const saved = await this.saveWorkHistory.execute(user.userId, history, from);
    if (saved === 'changed') throw new ConflictException({ error: 'changed' });
    if ('refused' in saved) throw refused(saved.refused);
    return response(saved);
  }
}
