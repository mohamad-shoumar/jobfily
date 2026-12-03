import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  UseGuards,
} from '@nestjs/common';
import type { ConnectionsResponse } from '@jobfily/shared';
import type { CurrentUser } from '../../identity/application/sessions.js';
import { SessionGuard, SignedIn } from '../../identity/interface/guards.js';
import { DisconnectConnection, ListConnections } from '../application/connections.js';

/**
 * The assistants the signed-in user connected over MCP, on their account page. The user is always the
 * session's; another user's connection is 404, like one that does not exist (eval 13).
 */
@Controller('me/connections')
@UseGuards(SessionGuard)
export class ConnectionsController {
  constructor(
    @Inject(ListConnections) private readonly listConnections: ListConnections,
    @Inject(DisconnectConnection) private readonly disconnect: DisconnectConnection,
  ) {}

  @Get()
  async list(@SignedIn() user: CurrentUser): Promise<ConnectionsResponse> {
    const connections = await this.listConnections.execute(user.userId);
    return {
      connections: connections.map((c) => ({ ...c, connectedAt: c.connectedAt.toISOString() })),
    };
  }

  /** Disconnects one assistant: its tokens stop working at once. */
  @Delete(':id')
  @HttpCode(204)
  async revoke(@SignedIn() user: CurrentUser, @Param('id') id: string): Promise<void> {
    if ((await this.disconnect.execute(user.userId, id)) === 'not_found')
      throw new NotFoundException({ error: 'not_found' });
  }
}
