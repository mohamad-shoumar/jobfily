import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/config.js';
import type { HttpRequest, HttpResponse } from '../../identity/interface/http.js';
import {
  AuthenticateBearer,
  CountConnectionRequest,
  type Principal,
} from '../../mcp/application/oauth.js';
import { EXTENSION_SCOPE, grants } from '../../mcp/domain/scopes.js';
import { isExtensionOrigin } from '../domain/extension-origin.js';

type ExtensionRequest = HttpRequest & { extension?: Principal };

/**
 * Lets in the Joblify extension with its own token, and no one else (ADR 018). In order: the Origin,
 * the bearer token (issued for the autofill resource, so an assistant's never passes), the
 * connection's rate limit, the scope. The session cookie is never read, so there is nothing for
 * another site's page to ride on.
 */
@Injectable()
export class ExtensionGuard implements CanActivate {
  constructor(
    @Inject(AuthenticateBearer) private readonly authenticate: AuthenticateBearer,
    @Inject(CountConnectionRequest) private readonly limit: CountConnectionRequest,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<ExtensionRequest>();
    const res = http.getResponse<HttpResponse>();
    if (!isExtensionOrigin(req.headers.origin, this.config.extensionStoreId))
      throw new ForbiddenException({ error: 'wrong_origin' });

    const auth = await this.authenticate.execute(req.headers.authorization);
    if (!auth.ok) {
      res.setHeader(
        'WWW-Authenticate',
        auth.reason === 'missing' ? 'Bearer' : 'Bearer error="invalid_token"',
      );
      throw new UnauthorizedException({ error: 'not_connected' });
    }

    const limited = await this.limit.execute(auth.principal.connectionId);
    if (!limited.ok) {
      res.setHeader('Retry-After', String(limited.retryAfterSeconds));
      throw new HttpException({ error: 'too_many_requests' }, HttpStatus.TOO_MANY_REQUESTS);
    }

    if (!grants(auth.principal.scopes, EXTENSION_SCOPE))
      throw new ForbiddenException({ error: 'insufficient_scope' });
    req.extension = auth.principal;
    return true;
  }
}

/** The id of the user whose extension ExtensionGuard let in. */
export const ExtensionUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string =>
    context.switchToHttp().getRequest<ExtensionRequest>().extension!.userId,
);
