import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { ConsentAnswer, ConsentResponse } from '@jobfily/shared';
import type { CurrentUser } from '../../identity/application/sessions.js';
import { SessionGuard, SignedIn } from '../../identity/interface/guards.js';
import type { HttpRequest, HttpResponse } from '../../identity/interface/http.js';
import { RegisterClient } from '../application/clients.js';
import {
  AnswerConsent,
  GetConsent,
  IssueTokens,
  RevokeToken,
  StartAuthorization,
} from '../application/oauth.js';
import type { McpEndpoints } from '../domain/resource.js';
import { MCP_ENDPOINTS } from './mcp.tokens.js';

const notFound = () => new NotFoundException({ error: 'not_found' });

const asRecord = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};

/**
 * The authorization server (ADR 014), under /oauth on the api (the app's /api/oauth). The token,
 * registration and revocation endpoints are called by clients' servers, with no cookie, so they take
 * no session and need no Origin check. The consent routes are the web app's: a session, and the app's
 * Origin on every change (SessionGuard).
 */
@Controller('oauth')
export class OAuthController {
  constructor(
    @Inject(MCP_ENDPOINTS) private readonly endpoints: McpEndpoints,
    @Inject(StartAuthorization) private readonly start: StartAuthorization,
    @Inject(GetConsent) private readonly consent: GetConsent,
    @Inject(AnswerConsent) private readonly answer: AnswerConsent,
    @Inject(IssueTokens) private readonly tokens: IssueTokens,
    @Inject(RevokeToken) private readonly revokeToken: RevokeToken,
    @Inject(RegisterClient) private readonly registerClient: RegisterClient,
  ) {}

  /**
   * The authorization endpoint: a top-level navigation from the client. The browser goes on to the
   * consent page, or back to the client with an error, or, when the client or its redirect URI cannot
   * be trusted, to the consent page with a fixed reason and never to the redirect URI. Limited per
   * client IP: over it, 429 with Retry-After, and nothing is fetched.
   */
  @Get('authorize')
  async authorize(
    @Query() query: Record<string, unknown>,
    @Req() req: HttpRequest,
    @Res() res: HttpResponse,
  ) {
    const started = await this.start.execute(query, req.ip ?? 'unknown');
    if (started.kind === 'rate_limited') {
      res.setHeader('Retry-After', String(started.retryAfterSeconds));
      throw new HttpException({ error: 'rate_limited' }, 429);
    }
    if (started.kind === 'error_page') {
      const page = new URL(this.endpoints.consentPage);
      page.searchParams.set('error', started.reason);
      return res.redirect(302, page.toString());
    }
    return res.redirect(302, started.url);
  }

  /** The token endpoint (form-encoded, RFC 6749 section 3.2). Never cached. */
  @Post('token')
  @HttpCode(200)
  async token(@Body() body: unknown, @Res({ passthrough: true }) res: HttpResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    const result = await this.tokens.execute(asRecord(body));
    if (!result.ok)
      throw new HttpException(
        { error: result.error, error_description: result.description },
        result.status,
      );
    return result.body;
  }

  /** Token revocation (RFC 7009): 200 whatever happened, so it tells nothing about a token. */
  @Post('revoke')
  @HttpCode(200)
  async revoke(@Body() body: unknown): Promise<void> {
    await this.revokeToken.execute(asRecord(body));
  }

  /** Dynamic client registration (RFC 7591). Every client is public; limited per IP. */
  @Post('register')
  @HttpCode(201)
  async register(
    @Body() body: unknown,
    @Req() req: HttpRequest,
    @Res({ passthrough: true }) res: HttpResponse,
  ) {
    const registered = await this.registerClient.execute({ body, ip: req.ip ?? 'unknown' });
    if (registered.kind === 'rate_limited') {
      res.setHeader('Retry-After', String(registered.retryAfterSeconds));
      throw new HttpException({ error: 'rate_limited' }, 429);
    }
    if (registered.kind === 'invalid')
      throw new HttpException(
        { error: registered.error, error_description: registered.description },
        400,
      );
    const { client, issuedAt } = registered;
    res.setHeader('Cache-Control', 'no-store');
    return {
      client_id: client.id,
      client_id_issued_at: Math.floor(issuedAt.getTime() / 1000),
      ...(client.name !== null ? { client_name: client.name } : {}),
      ...(client.uri !== null ? { client_uri: client.uri } : {}),
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  /** The consent page reads the pending request: who asks, where the code goes, which scopes. */
  @Get('requests/:id')
  @UseGuards(SessionGuard)
  async request(@Param('id') id: string): Promise<ConsentResponse> {
    const view = await this.consent.execute(id);
    if (!view) throw notFound();
    return view;
  }

  /** The signed-in user approves: the code goes to the client's redirect URI. */
  @Post('requests/:id/approve')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async approve(@SignedIn() user: CurrentUser, @Param('id') id: string): Promise<ConsentAnswer> {
    const answered = await this.answer.approve(user.userId, id);
    if (!answered) throw notFound();
    return answered;
  }

  /** The signed-in user denies: the client gets access_denied. */
  @Post('requests/:id/deny')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async deny(@Param('id') id: string): Promise<ConsentAnswer> {
    const answered = await this.answer.deny(id);
    if (!answered) throw notFound();
    return answered;
  }
}
