import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ResolveSession, type CurrentUser } from '../application/sessions.js';
import { clearCookie, cookieIn } from '../domain/cookies.js';
import { changesState, sameOrigin } from '../domain/origin.js';
import { addCookies, type HttpRequest, type HttpResponse } from './http.js';
import { IDENTITY_SETTINGS, type IdentitySettings } from './identity.tokens.js';

function checkOrigin(req: HttpRequest, settings: IdentitySettings): void {
  if (changesState(req.method) && !sameOrigin(req.headers.origin, settings.appOrigin))
    throw new ForbiddenException({ error: 'cross_site_request' });
}

/**
 * The CSRF check for identity's own routes that change state without a session (asking for a link,
 * using one): the request's Origin must be the app's.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(IDENTITY_SETTINGS) private readonly settings: IdentitySettings) {}

  canActivate(context: ExecutionContext): boolean {
    checkOrigin(context.switchToHttp().getRequest<HttpRequest>(), this.settings);
    return true;
  }
}

/**
 * Resolves the signed-in user from the session cookie, for every route that needs one. A request
 * that changes state must also come from the app's origin (403 otherwise), so any route guarded here
 * gets the CSRF check. No live session: 401, and a stale cookie is cleared.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(ResolveSession) private readonly resolve: ResolveSession,
    @Inject(IDENTITY_SETTINGS) private readonly settings: IdentitySettings,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<HttpRequest>();
    checkOrigin(req, this.settings);
    const header = req.headers.cookie;
    const token = cookieIn(
      typeof header === 'string' ? header : undefined,
      this.settings.sessionCookie,
    );
    const user = await this.resolve.execute(token);
    if (!user) {
      if (token !== undefined)
        addCookies(
          http.getResponse<HttpResponse>(),
          clearCookie(this.settings.sessionCookie, { secure: this.settings.secureCookies }),
        );
      throw new UnauthorizedException({ error: 'signed_out' });
    }
    req.user = user;
    return true;
  }
}

/** The user SessionGuard resolved. */
export const SignedIn = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentUser =>
    context.switchToHttp().getRequest<HttpRequest>().user!,
);
