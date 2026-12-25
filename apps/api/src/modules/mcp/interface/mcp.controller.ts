import type { IncomingMessage, ServerResponse } from 'node:http';
import { All, Controller, Inject, Logger, Req, Res } from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { IdentitySettings } from '../../identity/interface/identity.tokens.js';
import { IDENTITY_SETTINGS } from '../../identity/interface/identity.tokens.js';
import { AuthenticateBearer, CountConnectionRequest } from '../application/oauth.js';
import { bearerChallenge } from '../domain/bearer.js';
import { MAX_BATCH } from '../domain/limits.js';
import type { McpEndpoints } from '../domain/resource.js';
import {
  ASSISTANT_SCOPES,
  type ToolName,
  grants,
  scopeForTool,
  scopeText,
} from '../domain/scopes.js';
import { type ToolCallRecord, type ToolServices, buildMcpServer } from './mcp-tools.js';
import { MCP_ENDPOINTS, MCP_TOOL_SERVICES } from './mcp.tokens.js';

type Request = IncomingMessage & { body?: unknown };

const REFUSED_TOKEN: Record<string, string> = {
  invalid: 'The access token is not valid',
  expired: 'The access token expired',
  revoked: 'The access token was revoked',
  wrong_resource: 'The access token was issued for another resource',
};

/** A JSON answer that is not the MCP transport's: a JSON-RPC error with no id. */
function refuse(
  res: ServerResponse,
  status: number,
  message: string,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message } }));
}

/** The JSON-RPC requests in a body: one, or a batch (older clients). */
const messagesOf = (body: unknown): Record<string, unknown>[] =>
  (Array.isArray(body) ? body : [body]).filter(
    (m): m is Record<string, unknown> => m !== null && typeof m === 'object',
  );

/**
 * The MCP endpoint (the app's /api/mcp), Streamable HTTP, stateless: every POST is answered on its
 * own, by a server built for the user and client its access token names. In order: the Origin of a
 * web page (DNS rebinding), the bearer token (RFC 6750, RFC 9728: a 401 points to the metadata), the
 * connection's rate limit, the size of a batch, the scope a tool call needs (403 insufficient_scope), then the SDK's
 * transport. Every tool call is logged with user, client, tool, time and outcome, never its arguments.
 */
@Controller('mcp')
export class McpController {
  private readonly log = new Logger('McpToolCall');

  constructor(
    @Inject(MCP_ENDPOINTS) private readonly endpoints: McpEndpoints,
    @Inject(IDENTITY_SETTINGS) private readonly identity: IdentitySettings,
    @Inject(AuthenticateBearer) private readonly authenticate: AuthenticateBearer,
    @Inject(CountConnectionRequest) private readonly limit: CountConnectionRequest,
    @Inject(MCP_TOOL_SERVICES) private readonly services: ToolServices,
  ) {}

  private challenge(error?: 'invalid_token' | 'insufficient_scope', description?: string): string {
    return bearerChallenge({
      resourceMetadata: this.endpoints.resourceMetadata,
      scope: scopeText(ASSISTANT_SCOPES),
      ...(error ? { error } : {}),
      ...(description ? { description } : {}),
    });
  }

  private record(call: ToolCallRecord): void {
    this.log.log(`mcp tool call ${JSON.stringify(call)}`);
  }

  @All()
  async handle(@Req() req: Request, @Res() res: ServerResponse): Promise<void> {
    const started = performance.now();
    /** The tool calls in this request, by tool name ("unknown" for a name that is no tool). */
    const calls = messagesOf(req.body)
      .filter((m) => m.method === 'tools/call')
      .map((m) => {
        const name = ((m.params ?? {}) as Record<string, unknown>).name;
        return scopeForTool(name) === null ? 'unknown' : (name as ToolName);
      });
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== this.identity.appOrigin)
      return refuse(res, 403, 'Forbidden: this origin may not call the MCP server');

    const auth = await this.authenticate.execute(req.headers.authorization);
    if (!auth.ok) {
      const challenge =
        auth.reason === 'missing'
          ? this.challenge()
          : this.challenge('invalid_token', REFUSED_TOKEN[auth.reason]);
      return refuse(res, 401, 'Unauthorized', { 'www-authenticate': challenge });
    }
    const { principal } = auth;
    const refused = () => {
      for (const tool of calls)
        this.record({
          user: principal.userId,
          client: principal.clientId,
          tool,
          ms: Math.round(performance.now() - started),
          outcome: 'refused',
        });
    };

    const limited = await this.limit.execute(
      principal.connectionId,
      Math.max(1, messagesOf(req.body).length),
    );
    if (!limited.ok) {
      refused();
      return refuse(res, 429, 'Too many requests', {
        'retry-after': String(limited.retryAfterSeconds),
      });
    }

    if (req.method !== 'POST') {
      // Stateless: no server-to-client stream (GET) and no session to end (DELETE).
      res.writeHead(405, { allow: 'POST' });
      res.end();
      return;
    }

    if (Array.isArray(req.body) && req.body.length > MAX_BATCH) {
      refused();
      return refuse(res, 400, `Too many messages in one request: send at most ${MAX_BATCH}`);
    }

    for (const message of messagesOf(req.body)) {
      if (message.method !== 'tools/call') continue;
      const params = (message.params ?? {}) as Record<string, unknown>;
      const needed = scopeForTool(params.name);
      if (needed !== null && !grants(principal.scopes, needed)) {
        refused();
        return refuse(res, 403, 'Forbidden: insufficient scope', {
          'www-authenticate': this.challenge(
            'insufficient_scope',
            `${String(params.name)} needs ${needed}`,
          ),
        });
      }
    }

    // The tools log their own calls; a call that never reached one (arguments the schema refused, a
    // tool that does not exist) is logged as an error once the transport has answered.
    const ran: string[] = [];
    const server = buildMcpServer(principal, this.services, (call: ToolCallRecord) => {
      ran.push(call.tool);
      this.record(call);
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    // null, never undefined: with no parsed body the transport would read the request itself and run
    // tool calls the scope check above never saw (its Content-Type test is looser than Express's).
    await transport.handleRequest(req, res, req.body ?? null);
    for (const tool of calls) {
      const at = ran.indexOf(tool);
      if (at !== -1) {
        ran.splice(at, 1);
        continue;
      }
      this.record({
        user: principal.userId,
        client: principal.clientId,
        tool,
        ms: Math.round(performance.now() - started),
        outcome: 'error',
      });
    }
  }
}
