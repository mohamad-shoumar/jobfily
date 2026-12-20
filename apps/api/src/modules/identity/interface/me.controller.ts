import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { MeResponse, SessionsResponse } from '@jobfily/shared';
import { DeleteAccount, GetAccount } from '../application/account.js';
import { ListSessions, RevokeSession, type CurrentUser } from '../application/sessions.js';
import { clearCookie } from '../domain/cookies.js';
import { isOwner } from '../domain/owners.js';
import { addCookies, type HttpResponse } from './http.js';
import { IDENTITY_SETTINGS, type IdentitySettings } from './identity.tokens.js';
import { SessionGuard, SignedIn } from './guards.js';

/** Who is signed in; `owner: true` only for a site owner, and no such field for anyone else. */
export function meResponse(email: string, settings: IdentitySettings): MeResponse {
  return isOwner(email, settings.owners) ? { email, owner: true } : { email };
}

/**
 * The signed-in user's own things. Every use case takes the user id from the session, never from the
 * request, and a row that is not theirs is "not found" (404), never "forbidden" (eval 13).
 */
@Controller('me')
@UseGuards(SessionGuard)
export class MeController {
  constructor(
    @Inject(IDENTITY_SETTINGS) private readonly settings: IdentitySettings,
    @Inject(GetAccount) private readonly getAccount: GetAccount,
    @Inject(DeleteAccount) private readonly deleteAccount: DeleteAccount,
    @Inject(ListSessions) private readonly listSessions: ListSessions,
    @Inject(RevokeSession) private readonly revokeSession: RevokeSession,
  ) {}

  @Get()
  async me(@SignedIn() user: CurrentUser): Promise<MeResponse> {
    const account = await this.getAccount.execute(user.userId);
    if (!account) throw new UnauthorizedException({ error: 'signed_out' });
    return meResponse(account.email, this.settings);
  }

  @Get('sessions')
  async sessions(@SignedIn() user: CurrentUser): Promise<SessionsResponse> {
    const list = await this.listSessions.execute(user.userId, user.sessionId);
    return {
      sessions: list.map((s) => ({
        id: s.id,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        current: s.current,
      })),
    };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(@SignedIn() user: CurrentUser, @Param('id') id: string): Promise<void> {
    if ((await this.revokeSession.execute(user.userId, id)) === 'not_found')
      throw new NotFoundException({ error: 'not_found' });
  }

  /** Deletes the account and everything that is the user's (data rule 1). */
  @Delete()
  @HttpCode(204)
  async delete(
    @SignedIn() user: CurrentUser,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<void> {
    await this.deleteAccount.execute(user.userId);
    addCookies(
      res,
      clearCookie(this.settings.sessionCookie, { secure: this.settings.secureCookies }),
    );
  }
}
