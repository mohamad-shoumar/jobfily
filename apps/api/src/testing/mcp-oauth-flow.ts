import { randomBytes } from 'node:crypto';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { MemoryMail } from './identity-memory-ports.js';

/**
 * The whole OAuth flow as an MCP client meets it, driven by the SDK's own client: discovery through
 * the 401, registration (or a metadata document), the authorization request, the user's approval on
 * the consent page with a signed-in session, the code, the token, and the MCP calls. The only part
 * played by the test is the user's browser, through the same HTTP routes the consent page calls.
 */

/** Signs a made-up user in by email link through the app origin; the session cookie, as "name=value". */
export async function signIn(origin: string, mail: MemoryMail, email: string): Promise<string> {
  const json = { 'content-type': 'application/json', origin };
  const start = await fetch(`${origin}/api/auth/email/start`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({ email }),
  });
  if (start.status !== 202) throw new Error(`email start answered ${start.status}`);
  const token = new URL(mail.sent.at(-1)!.link).hash.replace(/^#token=/, '');
  const verify = await fetch(`${origin}/api/auth/email/verify`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({ token }),
  });
  if (verify.status !== 200) throw new Error(`email verify answered ${verify.status}`);
  return verify.headers.getSetCookie()[0]!.split(';')[0]!;
}

export interface Approval {
  /** The consent page's request id. */
  requestId: string;
  /** What the consent page shows (GET /api/oauth/requests/:id). */
  consent: Record<string, unknown>;
  code: string;
  /** The state and issuer the client got back with the code. */
  state: string | null;
  iss: string | null;
}

/**
 * The user's browser: opens the authorization URL, lands on the consent page, which reads the request
 * and approves it with the session cookie; gives back the code sent to the client's redirect URI.
 */
export async function approveInBrowser(
  origin: string,
  cookie: string,
  authorizationUrl: URL,
): Promise<Approval> {
  const authorize = await fetch(authorizationUrl, { redirect: 'manual' });
  const consentUrl = new URL(authorize.headers.get('location') ?? '', origin);
  if (authorize.status !== 302 || consentUrl.pathname !== '/oauth/consent')
    throw new Error(`authorize answered ${authorize.status} to ${consentUrl}`);
  const requestId = consentUrl.searchParams.get('request')!;
  const view = await fetch(`${origin}/api/oauth/requests/${requestId}`, { headers: { cookie } });
  if (view.status !== 200) throw new Error(`consent view answered ${view.status}`);
  const approve = await fetch(`${origin}/api/oauth/requests/${requestId}/approve`, {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: '{}',
  });
  if (approve.status !== 200) throw new Error(`approve answered ${approve.status}`);
  const back = new URL(((await approve.json()) as { redirectTo: string }).redirectTo);
  return {
    requestId,
    consent: (await view.json()) as Record<string, unknown>,
    code: back.searchParams.get('code')!,
    state: back.searchParams.get('state'),
    iss: back.searchParams.get('iss'),
  };
}

/** An OAuth client for the SDK: in-memory storage, and the browser played by `approveInBrowser`. */
export class TestOAuthProvider implements OAuthClientProvider {
  info: OAuthClientInformationMixed | undefined;
  saved: OAuthTokens | undefined;
  verifier = '';
  sentState = '';
  approval: Approval | undefined;

  constructor(
    private readonly options: {
      origin: string;
      cookie: string;
      redirectUrl?: string;
      /** A client ID metadata document URL to use as the client_id, instead of registering. */
      clientMetadataUrl?: string;
      scope?: string;
      clientName?: string;
    },
  ) {}

  get redirectUrl(): string {
    return this.options.redirectUrl ?? 'http://127.0.0.1:43123/callback';
  }

  get clientMetadataUrl(): string | undefined {
    return this.options.clientMetadataUrl;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: this.options.clientName ?? 'Jobfily test client',
      redirect_uris: [this.redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      ...(this.options.scope ? { scope: this.options.scope } : {}),
    };
  }

  state(): string {
    this.sentState = randomBytes(8).toString('hex');
    return this.sentState;
  }

  clientInformation() {
    return this.info;
  }

  saveClientInformation(info: OAuthClientInformationMixed) {
    this.info = info;
  }

  tokens() {
    return this.saved;
  }

  saveTokens(tokens: OAuthTokens) {
    this.saved = tokens;
  }

  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }

  codeVerifier() {
    return this.verifier;
  }

  async redirectToAuthorization(url: URL) {
    this.approval = await approveInBrowser(this.options.origin, this.options.cookie, url);
  }
}

/** The SDK client over Streamable HTTP to `<origin>/api/mcp`. */
export function mcpTransport(origin: string, provider?: OAuthClientProvider) {
  return new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), {
    ...(provider ? { authProvider: provider } : {}),
  });
}

/**
 * Connects the SDK client as the signed-in user: the first attempt meets the 401 and runs the OAuth
 * flow, the code is traded for tokens, and the second attempt connects.
 */
export async function connectWithOAuth(
  provider: TestOAuthProvider,
  origin: string,
): Promise<Client> {
  const first = mcpTransport(origin, provider);
  const client = new Client({ name: 'jobfily-test', version: '1.0.0' });
  try {
    await client.connect(first);
    return client;
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
  }
  if (provider.approval?.state !== provider.sentState) throw new Error('state came back changed');
  await first.finishAuth(provider.approval!.code);
  const connected = new Client({ name: 'jobfily-test', version: '1.0.0' });
  await connected.connect(mcpTransport(origin, provider));
  return connected;
}
