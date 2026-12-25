import type { IncomingMessage } from 'node:http';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Patch,
  PayloadTooLargeException,
  Put,
  Req,
  Res,
  StreamableFile,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import {
  MAX_RESUME_BYTES,
  ProfilePatch,
  type ProfileResponse,
  type ResumeInfo,
} from '@jobfily/shared';
import type { CurrentUser } from '../../identity/application/sessions.js';
import { SessionGuard, SignedIn } from '../../identity/interface/guards.js';
import type { HttpResponse } from '../../identity/interface/http.js';
import { problemsOf, refused } from '../../shortlist/interface/refused.js';
import {
  DeleteResume,
  GetProfile,
  GetResume,
  UpdateProfile,
  UploadResume,
} from '../application/profile.js';
import { cleanFileName } from '../domain/resume.js';
import { attachment, declaredLength, isPdfContentType, readCapped } from './pdf-body.js';
import { profileResponse, resumeResponse } from './profile-response.js';
import { unstorableText } from '../../../shared/stored-text.js';

const pdfOnly = () => new UnsupportedMediaTypeException({ error: 'pdf_only' });

/**
 * 413, at once. The connection is not closed: Node reads what is still coming and drops it (within
 * the server's request timeout), so the client reads this answer instead of a broken connection.
 */
const tooLarge = () => new PayloadTooLargeException({ error: 'too_large' });

const header = (req: IncomingMessage, name: string): string | undefined => {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

/**
 * The signed-in user's profile and CV, under /me (SessionGuard: a session, and the app's Origin on
 * every change). The user is always the session's, never an id from the path, query or body, so a
 * user only ever reads or changes their own (data rule 7, eval 13).
 */
@Controller('me')
@UseGuards(SessionGuard)
export class ProfileController {
  constructor(
    @Inject(GetProfile) private readonly getProfile: GetProfile,
    @Inject(UpdateProfile) private readonly updateProfile: UpdateProfile,
    @Inject(UploadResume) private readonly uploadResume: UploadResume,
    @Inject(GetResume) private readonly getResume: GetResume,
    @Inject(DeleteResume) private readonly deleteResume: DeleteResume,
  ) {}

  /** The profile; a user who saved nothing gets the empty one (every answer blank). */
  @Get('profile')
  async profile(@SignedIn() user: CurrentUser): Promise<ProfileResponse> {
    return profileResponse(await this.getProfile.execute(user.userId));
  }

  /**
   * Changes the profile (packages/shared ProfilePatch, a JSON body): each answer group given
   * replaces the saved group whole, a group left out is kept; `field` given (null included)
   * replaces it; `onboarded: true` marks the onboarding finished, the first time only;
   * `notifyWhenFieldOpens` asks (true) or stops asking (false) to be emailed when the field gets
   * jobs, refused (400) while the field, as the patch leaves it, is software or none.
   */
  @Patch('profile')
  async patch(@SignedIn() user: CurrentUser, @Body() body: unknown): Promise<ProfileResponse> {
    const parsed = ProfilePatch.safeParse(body);
    if (!parsed.success) throw refused(problemsOf(parsed.error.issues));
    const { field, answers, onboarded, notifyWhenFieldOpens } = parsed.data;
    const unstorable = unstorableText(answers, 'answers');
    if (unstorable.length > 0)
      throw refused(unstorable.map((path) => `${path}: a character that cannot be saved`));
    const saved = await this.updateProfile.execute(user.userId, {
      field,
      answers,
      onboarded,
      notifyWhenFieldOpens,
    });
    if (saved === 'field_not_waiting')
      throw refused(['notifyWhenFieldOpens: only for a field with no jobs yet']);
    return profileResponse(saved);
  }

  /**
   * Uploads the CV: the PDF itself as the body (Content-Type: application/pdf), at most
   * MAX_RESUME_BYTES, its name in X-File-Name (URI-encoded). It replaces any CV before. The body is
   * read here, counted as it comes: the api's JSON parser never reads this content type.
   */
  @Put('resume')
  async upload(@SignedIn() user: CurrentUser, @Req() req: IncomingMessage): Promise<ResumeInfo> {
    if (!isPdfContentType(req.headers['content-type'])) throw pdfOnly();
    const length = declaredLength(req.headers['content-length']);
    if (length !== null && length > MAX_RESUME_BYTES) throw tooLarge();
    const content = await readCapped(req, MAX_RESUME_BYTES);
    if (content === 'too_large') throw tooLarge();
    const saved = await this.uploadResume.execute(user.userId, {
      fileName: cleanFileName(header(req, 'x-file-name')),
      content,
    });
    if (saved === 'too_large') throw tooLarge();
    if (saved === 'not_pdf') throw pdfOnly();
    return resumeResponse(saved);
  }

  /** The CV as it was uploaded, to download; 404 when there is none. */
  @Get('resume')
  async download(
    @SignedIn() user: CurrentUser,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<StreamableFile> {
    const file = await this.getResume.execute(user.userId);
    if (!file) throw new NotFoundException({ error: 'not_found' });
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(file.content, {
      type: 'application/pdf',
      disposition: attachment(file.fileName),
      length: file.content.length,
    });
  }

  /** Deletes the CV; 204 whether or not there was one. */
  @Delete('resume')
  @HttpCode(204)
  async remove(@SignedIn() user: CurrentUser): Promise<void> {
    await this.deleteResume.execute(user.userId);
  }
}
