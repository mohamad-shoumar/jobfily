import { createHash, randomBytes } from 'node:crypto';
import { EXTENSION_REDIRECT_URI } from '@jobfily/shared';
import request from 'supertest';
import { APP, type SignedInApi } from './signed-in-api.js';

export interface Connected {
  accessToken: string;
  refreshToken: string;
  /** The connection, as the account page lists it. */
  connectionId: string;
}

let address = 0;

/**
 * Connects an OAuth client to the signed-in user's account, as the client and the consent page do it
 * over HTTP: register, authorize, allow, trade the code.
 */
async function connectClient(
  api: SignedInApi,
  cookie: string,
  client: { name: string; redirectUri: string; scope?: string; resource: string },
): Promise<Connected> {
  const http = request(api.app.getHttpServer());
  // Registrations and authorizations are counted per address.
  const ip = `203.0.113.${(address = (address % 250) + 1)}`;
  const registered = await http
    .post('/oauth/register')
    .set('X-Forwarded-For', ip)
    .send({ client_name: client.name, redirect_uris: [client.redirectUri] })
    .expect(201);
  const { client_id } = registered.body as { client_id: string };
  const verifier = randomBytes(32).toString('base64url');
  const authorized = await http
    .get('/oauth/authorize')
    .set('X-Forwarded-For', ip)
    .query({
      response_type: 'code',
      client_id,
      redirect_uri: client.redirectUri,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: client.resource,
      ...(client.scope === undefined ? {} : { scope: client.scope }),
    })
    .expect(302);
  const asked = new URL(authorized.headers.location!).searchParams.get('request');
  if (!asked) throw new Error(`no consent page: ${authorized.headers.location}`);
  const allowed = await api
    .as(cookie)('post', `/oauth/requests/${asked}/approve`)
    .send({})
    .expect(200);
  const { redirectTo } = allowed.body as { redirectTo: string };
  const traded = await http
    .post('/oauth/token')
    .type('form')
    .send({
      grant_type: 'authorization_code',
      code: new URL(redirectTo).searchParams.get('code'),
      code_verifier: verifier,
      client_id,
      redirect_uri: client.redirectUri,
    })
    .expect(200);
  const tokens = traded.body as { access_token: string; refresh_token: string };
  const listed = await api.as(cookie)('get', '/me/connections').expect(200);
  const { connections } = listed.body as { connections: { id: string; clientId: string }[] };
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    connectionId: connections.find((c) => c.clientId === client_id)!.id,
  };
}

/** The Jobfily extension, connected to the user's account (ADR 018). */
export const connectExtension = (api: SignedInApi, cookie: string): Promise<Connected> =>
  connectClient(api, cookie, {
    name: 'Jobfily extension',
    redirectUri: EXTENSION_REDIRECT_URI,
    scope: 'autofill',
    resource: `${APP}/api/autofill`,
  });

/** An assistant, connected over MCP with every scope one may have, or only these. */
export const connectAssistant = (
  api: SignedInApi,
  cookie: string,
  scope?: string,
): Promise<Connected> =>
  connectClient(api, cookie, {
    name: 'Some assistant',
    redirectUri: 'http://127.0.0.1:43123/callback',
    ...(scope === undefined ? {} : { scope }),
    resource: `${APP}/api/mcp`,
  });
