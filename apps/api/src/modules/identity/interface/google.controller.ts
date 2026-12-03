import { Controller, Get, Inject, Logger, Query, Req, Res } from '@nestjs/common';
import { FinishGoogleSignIn, StartGoogleSignIn } from '../application/google-sign-in.js';
import { clearCookie, cookieIn, setCookie } from '../domain/cookies.js';
import { sessionCookie } from './auth.controller.js';
import { addCookies, type HttpRequest, type HttpResponse } from './http.js';
import { IDENTITY_SETTINGS, type IdentitySettings } from './identity.tokens.js';

/** The browser's state for one Google sign-in; __Host- over https, like the session cookie. */
export function googleStateCookieName(secure: boolean): string {
  return secure ? '__Host-jobfily_google_state' : 'jobfily_google_state';
}

/**
 * "Continue with Google", mounted only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. Both
 * routes are top-level GET navigations. The callback creates a session, so it is guarded by the
 * OAuth state instead of the Origin check: the state in Google's redirect must equal the state cookie
 * this browser got at start, and the stored attempt is used once.
 */
@Controller('auth/google')
export class GoogleController {
  private readonly logger = new Logger('GoogleSignIn');

  constructor(
    @Inject(IDENTITY_SETTINGS) private readonly settings: IdentitySettings,
    @Inject(StartGoogleSignIn) private readonly start: StartGoogleSignIn,
    @Inject(FinishGoogleSignIn) private readonly finish: FinishGoogleSignIn,
  ) {}

  private get stateCookie(): string {
    return googleStateCookieName(this.settings.secureCookies);
  }

  @Get('start')
  async begin(@Res() res: HttpResponse): Promise<void> {
    const { redirectTo, state, maxAgeSeconds } = await this.start.execute();
    addCookies(
      res,
      setCookie(this.stateCookie, state, { maxAgeSeconds, secure: this.settings.secureCookies }),
    );
    res.redirect(302, redirectTo);
  }

  @Get('callback')
  async callback(
    @Req() req: HttpRequest,
    @Query('code') code: unknown,
    @Query('state') state: unknown,
    @Res() res: HttpResponse,
  ): Promise<void> {
    const header = req.headers.cookie;
    const result = await this.finish.execute({
      code,
      state,
      stateCookie: cookieIn(typeof header === 'string' ? header : undefined, this.stateCookie),
    });
    addCookies(res, clearCookie(this.stateCookie, { secure: this.settings.secureCookies }));
    if (result.kind !== 'signed_in') {
      // The reason code only: never the code, the state or the token.
      this.logger.warn(`Google sign-in refused: ${result.reason}`);
      res.redirect(302, `${this.settings.appOrigin}/?sign_in=failed`);
      return;
    }
    addCookies(res, sessionCookie(this.settings, result.session));
    res.redirect(302, `${this.settings.appOrigin}/`);
  }
}
