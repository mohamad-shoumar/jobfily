import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Put,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  type AutofillPlan,
  AutofillReport,
  type AutofillRun,
  type MeResponse,
  SaveAnswers,
  type SaveAnswersResponse,
  UndoAnswer,
} from '@jobfily/shared';
import { unstorableText } from '../../../shared/stored-text.js';
import { GetAccount } from '../../identity/application/account.js';
import { GetResume } from '../../profile/application/profile.js';
import { attachment } from '../../profile/interface/pdf-body.js';
import { readAnswers } from '../../profile/interface/profile-response.js';
import { problemsOf, refused } from '../../shortlist/interface/refused.js';
import { MarkApplied } from '../../tracker/application/mark-applied.js';
import type { SaveAnswersResult } from '../application/answers.js';
import {
  GetFillPlan,
  type NoCard,
  ReportRun,
  SaveFormAnswers,
  UndoFormAnswer,
} from '../application/fill.js';
import { answerResponse } from './answers.controller.js';
import { ExtensionGuard, ExtensionUser } from './extension.guard.js';

const notFound = () => new NotFoundException({ error: 'not_found' });
/** The tracker's own 409s: the user said this job is not for them, or has as many cards as it takes. */
const refusedCard = (kind: NoCard) =>
  kind === 'not_found' ? notFound() : new ConflictException({ error: kind });

const kept = ({ saved, refused }: SaveAnswersResult) => ({
  saved: saved.map(answerResponse),
  refused,
});

/**
 * What the Joblify extension asks while it fills a job's form (ADR 018): a bearer token of its own
 * connection, never the session cookie (ExtensionGuard). The user is the token's, so another user's
 * card or answers are never reached (data rule 7). Bodies are JSON of at most 100 KB (Nest's limit;
 * a real form's report is a few KB). Answers and questions are never logged.
 */
@Controller('autofill')
@UseGuards(ExtensionGuard)
export class AutofillController {
  private readonly log = new Logger('Autofill');

  constructor(
    @Inject(GetAccount) private readonly getAccount: GetAccount,
    @Inject(GetFillPlan) private readonly getPlan: GetFillPlan,
    @Inject(GetResume) private readonly getResume: GetResume,
    @Inject(ReportRun) private readonly reportRun: ReportRun,
    @Inject(SaveFormAnswers) private readonly saveAnswers: SaveFormAnswers,
    @Inject(UndoFormAnswer) private readonly undoAnswer: UndoFormAnswer,
    @Inject(MarkApplied) private readonly markApplied: MarkApplied,
  ) {}

  /** Whose account the extension is connected to. */
  @Get('account')
  async account(@ExtensionUser() userId: string): Promise<MeResponse> {
    const account = await this.getAccount.execute(userId);
    if (!account) throw notFound();
    return { email: account.email };
  }

  /** All the extension needs to fill the job's form. */
  @Get('jobs/:jobId')
  async plan(
    @ExtensionUser() userId: string,
    @Param('jobId') jobId: string,
  ): Promise<AutofillPlan> {
    const plan = await this.getPlan.execute(userId, jobId);
    if (!plan) throw notFound();
    const { profile, resume } = plan.profile;
    const { work, education } = plan.workHistory;
    return {
      job: plan.job,
      email: plan.email,
      answers: profile ? readAnswers(profile.answers) : {},
      workHistory: { work, education },
      savedAnswers: plan.savedAnswers.map(answerResponse),
      jobAnswers: plan.jobAnswers.map(answerResponse),
      resume: resume && { fileName: resume.fileName, sizeBytes: resume.sizeBytes },
      questionCategories: plan.questionCategories,
    };
  }

  /** The user's CV, to attach to the form; 404 when there is none. */
  @Get('resume')
  async resume(@ExtensionUser() userId: string): Promise<StreamableFile> {
    const file = await this.getResume.execute(userId);
    if (!file) throw notFound();
    return new StreamableFile(file.content, {
      type: 'application/pdf',
      disposition: attachment(file.fileName),
      length: file.content.length,
    });
  }

  /** How the fill goes (AutofillReport). Its first report puts a job not on the tracker there. */
  @Put('jobs/:jobId/run')
  async run(
    @ExtensionUser() userId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown,
  ): Promise<AutofillRun> {
    const parsed = AutofillReport.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const bad = [
      ...unstorableText(parsed.data.needsYou, 'needsYou'),
      ...unstorableText(parsed.data.questions, 'questions'),
    ];
    if (bad.length > 0)
      throw refused(bad.map((path) => `${path}: a character that cannot be saved`));
    const result = await this.reportRun.execute(userId, jobId, parsed.data);
    if (result.kind !== 'done') throw refusedCard(result.kind);
    const { questions: _, startedAt, updatedAt, ...run } = result.value;
    const { state, failure, filled, total } = run;
    this.log.log(
      `autofill run ${JSON.stringify({ user: userId, job: jobId, state, failure, filled, total })}`,
    );
    return { ...run, startedAt: startedAt.toISOString(), updatedAt: updatedAt.toISOString() };
  }

  /** Keeps the answers the user typed on the form; says what was kept where. */
  @Post('jobs/:jobId/answers')
  @HttpCode(200)
  async answers(
    @ExtensionUser() userId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown,
  ): Promise<SaveAnswersResponse> {
    const parsed = SaveAnswers.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const result = await this.saveAnswers.execute(userId, jobId, parsed.data);
    if (result.kind !== 'done') throw refusedCard(result.kind);
    const { forAllJobs, forThisJob, profile } = result.value;
    return { forAllJobs: kept(forAllJobs), forThisJob: kept(forThisJob), profile };
  }

  /** Takes back one answer saved on the form (UndoAnswer): the user clicked Undo. */
  @Post('jobs/:jobId/answers/undo')
  @HttpCode(204)
  async undo(
    @ExtensionUser() userId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown,
  ): Promise<void> {
    const parsed = UndoAnswer.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    if ((await this.undoAnswer.execute(userId, jobId, parsed.data)) === 'not_found')
      throw notFound();
  }

  /** The site confirmed the application the user submitted: the card moves to Applied. */
  @Post('jobs/:jobId/applied')
  @HttpCode(204)
  async applied(@ExtensionUser() userId: string, @Param('jobId') jobId: string): Promise<void> {
    const result = await this.markApplied.execute(userId, jobId, 'extension');
    if (result !== 'done') throw refusedCard(result);
  }
}
