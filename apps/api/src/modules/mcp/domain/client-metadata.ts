import { acceptableRedirectUri } from './redirect-uri.js';
import { withoutHidden } from './untrusted-text.js';

/** What this server keeps of a client: shown on the consent page and checked on each request. */
export interface ClientMetadata {
  /** The name the client gives; null when it gave none. */
  name: string | null;
  /** The client's home page, https only; null when it gave none. */
  uri: string | null;
  redirectUris: string[];
}

export type ClientCheck =
  | { ok: true; client: ClientMetadata }
  | {
      ok: false;
      error: 'invalid_client_metadata' | 'invalid_redirect_uri';
      description: string;
    };

const MAX_NAME = 100;
const MAX_URI = 500;
const MAX_REDIRECT_URIS = 10;

const fail = (
  error: 'invalid_client_metadata' | 'invalid_redirect_uri',
  description: string,
): ClientCheck => ({ ok: false, error, description });

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const CONTROLS = new RegExp(CONTROL, 'g');

/** A name in one line: control and hidden characters out, outer spaces trimmed. */
const clean = (text: string) => withoutHidden(text.replace(CONTROLS, '')).trim();

/** An https URL as the clients table keeps one: written "https://", short, no control character. */
function httpsUrl(value: string): boolean {
  return (
    value.startsWith('https://') &&
    value.length <= MAX_URI &&
    !CONTROL.test(value) &&
    URL.canParse(value)
  );
}

/** The fields a registration and a metadata document share, checked the same way. */
function common(body: Record<string, unknown>, nameRequired: boolean): ClientCheck {
  const uris = body.redirect_uris;
  if (
    !Array.isArray(uris) ||
    uris.length === 0 ||
    uris.length > MAX_REDIRECT_URIS ||
    !uris.every((u) => typeof u === 'string')
  )
    return fail('invalid_redirect_uri', `redirect_uris must list 1 to ${MAX_REDIRECT_URIS} URIs`);
  if (!uris.every(acceptableRedirectUri))
    return fail(
      'invalid_redirect_uri',
      'redirect_uris must be https, or http on a loopback address',
    );

  const rawName = body.client_name;
  if (rawName !== undefined && typeof rawName !== 'string')
    return fail('invalid_client_metadata', 'client_name must be text');
  const name = typeof rawName === 'string' ? clean(rawName) : '';
  if (name.length > MAX_NAME)
    return fail('invalid_client_metadata', `client_name must be at most ${MAX_NAME} characters`);
  if (nameRequired && name === '')
    return fail('invalid_client_metadata', 'client_name is required');

  const uri = body.client_uri;
  if (uri !== undefined && (typeof uri !== 'string' || !httpsUrl(uri)))
    return fail('invalid_client_metadata', 'client_uri must be an https URL');

  const grantTypes = body.grant_types;
  if (
    grantTypes !== undefined &&
    !(Array.isArray(grantTypes) && grantTypes.includes('authorization_code'))
  )
    return fail('invalid_client_metadata', 'grant_types must include authorization_code');
  const responseTypes = body.response_types;
  if (
    responseTypes !== undefined &&
    !(Array.isArray(responseTypes) && responseTypes.includes('code'))
  )
    return fail('invalid_client_metadata', 'response_types must include code');

  return {
    ok: true,
    client: {
      name: name === '' ? null : name,
      uri: typeof uri === 'string' ? uri : null,
      redirectUris: uris as string[],
    },
  };
}

/**
 * A dynamic client registration request (RFC 7591). Every client is registered as a public client
 * (`token_endpoint_auth_method` none, with PKCE): this server issues no client secrets, so a client
 * asking for a secret method gets none back and uses none.
 */
export function checkRegistration(body: unknown): ClientCheck {
  if (!isObject(body)) return fail('invalid_client_metadata', 'the body must be a JSON object');
  return common(body, false);
}

/**
 * Whether a client_id is a client ID metadata document URL: https, with a path, no query, fragment
 * or user info (draft-ietf-oauth-client-id-metadata-document section 3).
 */
export function isMetadataDocumentUrl(clientId: string): boolean {
  if (!httpsUrl(clientId)) return false;
  const url = new URL(clientId);
  return (
    url.pathname !== '/' &&
    !url.search &&
    !url.hash &&
    !clientId.includes('#') &&
    !clientId.includes('?') &&
    !url.username &&
    !url.password
  );
}

/**
 * A fetched client ID metadata document. Its client_id must be exactly the URL it was fetched from,
 * it must name the client and its redirect URIs, carry no secret, and be able to use the token
 * endpoint as a public client (`none`), the only way this server offers. ChatGPT's document prefers
 * private_key_jwt but lists none among the methods it supports, which is enough.
 */
export function checkMetadataDocument(url: string, doc: unknown): ClientCheck {
  if (!isObject(doc)) return fail('invalid_client_metadata', 'the document must be a JSON object');
  if (doc.client_id !== url)
    return fail('invalid_client_metadata', 'client_id does not match the document URL');
  if ('client_secret' in doc || 'client_secret_expires_at' in doc)
    return fail('invalid_client_metadata', 'a metadata document must not hold a client secret');
  const method = doc.token_endpoint_auth_method;
  const methods = doc.token_endpoint_auth_methods_supported;
  const publicClient =
    method === undefined ||
    method === 'none' ||
    (Array.isArray(methods) && methods.includes('none'));
  if (!publicClient)
    return fail(
      'invalid_client_metadata',
      'this server accepts public clients only (token_endpoint_auth_method none)',
    );
  return common(doc, true);
}
