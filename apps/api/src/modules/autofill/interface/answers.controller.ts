import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  AnswerInput,
  MAX_SAVED_ANSWERS,
  type SavedAnswer,
  type SavedAnswersResponse,
} from '@jobfily/shared';
import type { CurrentUser } from '../../identity/application/sessions.js';
import { SessionGuard, SignedIn } from '../../identity/interface/guards.js';
import { problemsOf, refused } from '../../shortlist/interface/refused.js';
import { GetApplication } from '../../tracker/application/applications.js';
import {
  type AnswerView,
  DeleteSavedAnswer,
  ListJobAnswers,
  ListSavedAnswers,
  SaveAnswersForAllJobs,
} from '../application/answers.js';
import type { AnswerRefusal } from '../domain/answers.js';

/** A refusal as a 400's problem line, naming the field. */
const PROBLEMS: Record<AnswerRefusal, string> = {
  no_question: 'question: no letters or digits',
  bad_text: 'answer: a character that cannot be saved',
  about_company: 'question: about one company only',
  too_many: `question: at most ${MAX_SAVED_ANSWERS} answers are kept`,
};

/** A saved answer as the contract sends it. */
export const answerResponse = ({
  question,
  answer,
  updatedAt,
  source,
}: AnswerView): SavedAnswer => ({
  question,
  answer,
  updatedAt: updatedAt.toISOString(),
  ...(source !== undefined && { source }),
});

/**
 * The signed-in user's answers for all jobs, under /me (SessionGuard: a session, and the app's
 * Origin on every change). The user is always the session's, so another user's answer is 404 like
 * one that does not exist (data rule 7, eval 13).
 */
@Controller('me/answers')
@UseGuards(SessionGuard)
export class AnswersController {
  constructor(
    @Inject(ListSavedAnswers) private readonly listAnswers: ListSavedAnswers,
    @Inject(SaveAnswersForAllJobs) private readonly saveAnswers: SaveAnswersForAllJobs,
    @Inject(DeleteSavedAnswer) private readonly deleteAnswer: DeleteSavedAnswer,
  ) {}

  /** Every answer, by question. */
  @Get()
  async list(@SignedIn() user: CurrentUser): Promise<SavedAnswersResponse> {
    const answers = await this.listAnswers.execute(user.userId);
    return { answers: answers.map(answerResponse) };
  }

  /** Saves one answer (packages/shared AnswerInput), or changes the one to the same question. */
  @Put()
  async save(@SignedIn() user: CurrentUser, @Body() body: unknown): Promise<SavedAnswer> {
    const parsed = AnswerInput.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const result = await this.saveAnswers.execute(user.userId, [parsed.data], null);
    if (result.refused.length > 0) throw refused(result.refused.map((r) => PROBLEMS[r.reason]));
    return answerResponse(result.saved[0]!);
  }

  /** Deletes the answer to `question`; 404 when there is none. */
  @Delete()
  @HttpCode(204)
  async remove(@SignedIn() user: CurrentUser, @Query('question') question: unknown): Promise<void> {
    if (typeof question !== 'string') throw refused(['question: name one question']);
    if ((await this.deleteAnswer.execute(user.userId, question)) === 'not_found')
      throw new NotFoundException({ error: 'not_found' });
  }
}

/** The answers kept for one job of the signed-in user's tracker, whose card says how many there are. */
@Controller('me/applications/:jobId/answers')
@UseGuards(SessionGuard)
export class JobAnswersController {
  constructor(
    @Inject(ListJobAnswers) private readonly listAnswers: ListJobAnswers,
    @Inject(GetApplication) private readonly getApplication: GetApplication,
  ) {}

  /** By question; 404 when the user has no card for the job. */
  @Get()
  async list(
    @SignedIn() user: CurrentUser,
    @Param('jobId') jobId: string,
  ): Promise<SavedAnswersResponse> {
    if (!(await this.getApplication.execute(user.userId, jobId)))
      throw new NotFoundException({ error: 'not_found' });
    const answers = await this.listAnswers.execute(user.userId, jobId);
    return { answers: answers.map(answerResponse) };
  }
}
