import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { AuthOptions, MeResponse } from '@jobfily/shared';
import { RequestEmailLink, SignInWithEmailLink } from '../application/email-sign-in.js';
import {
  LogOutEverywhere,
  RevokeSession,
  type CurrentUser,
  type NewSession,
} from '../application/sessions.js';
import { clearCookie, setCookie } from '../domain/cookies.js';
import { SESSION_MAX_MS } from '../domain/session-policy.js';
import { addCookies, type HttpRequest, type HttpResponse } from './http.js';
import { IDENTITY_SETTINGS, type IdentitySettings } from './identity.tokens.js';
import { OriginGuard, SessionGuard, SignedIn } from './guards.js';
import { meResponse } from './me.controller.js';

const field = (body: unknown, name: string): unknown =>
  body !== null && typeof body === 'object' ? (body as Record<string, unknown>)[name] : undefined;

/** The Set-Cookie value for a session just made: it lasts until the session's absolute cap. */
export function sessionCookie(settings: IdentitySettings, session: NewSession): string {
  return setCookie(settings.sessionCookie, session.token, {
    maxAgeSeconds: SESSION_MAX_MS / 1000,
    secure: settings.secureCookies,
  });
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(IDENTITY_SETTINGS) private readonly settings: IdentitySettings,
    @Inject(RequestEmailLink) private readonly requestLink: RequestEmailLink,
    @Inject(SignInWithEmailLink) private readonly signIn: SignInWithEmailLink,
    @Inject(RevokeSession) private readonly revoke: RevokeSession,
    @Inject(LogOutEverywhere) private readonly logOutEverywhere: LogOutEverywhere,
  ) {}

  @Get('options')
  options(): AuthOptions {
    return { google: this.settings.googleEnabled };
  }

  /** 202 alike for every address: whether it has an account is never told. */
  @Post('email/start')
  @HttpCode(202)
  @UseGuards(OriginGuard)
  async startEmail(
    @Body() body: unknown,
    @Req() req: HttpRequest,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<{ sent: true }> {
    const result = await this.requestLink.execute({
      email: field(body, 'email'),
      ip: req.ip ?? 'unknown',
    });
    if (result.kind === 'invalid_email') throw new HttpException({ error: 'invalid_email' }, 400);
    if (result.kind === 'rate_limited') {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      throw new HttpException({ error: 'rate_limited' }, 429);
    }
    // A generic failure: the mail service's own text never reaches the browser.
    if (result.kind === 'send_failed') throw new HttpException({ error: 'send_failed' }, 502);
    return { sent: true };
  }

  /** Posted by the web page the link opens, so a mail scanner fetching the link uses nothing. */
  @Post('email/verify')
  @HttpCode(200)
  @UseGuards(OriginGuard)
  async verifyEmail(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<MeResponse> {
    const result = await this.signIn.execute(field(body, 'token'));
    if (result.kind !== 'signed_in') throw new HttpException({ error: 'invalid_link' }, 400);
    addCookies(res, sessionCookie(this.settings, result.session));
    return meResponse(result.user.email, this.settings);
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async logout(
    @SignedIn() user: CurrentUser,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<void> {
    await this.revoke.execute(user.userId, user.sessionId);
    addCookies(
      res,
      clearCookie(this.settings.sessionCookie, { secure: this.settings.secureCookies }),
    );
  }

  /**
   * Logs out every browser and disconnects every assistant connected over MCP (ADR 014): use it when
   * a device or an assistant account may be in someone else's hands.
   */
  @Post('logout-everywhere')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async logoutEverywhere(
    @SignedIn() user: CurrentUser,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<void> {
    await this.logOutEverywhere.execute(user.userId);
    addCookies(
      res,
      clearCookie(this.settings.sessionCookie, { secure: this.settings.secureCookies }),
    );
  }
}
