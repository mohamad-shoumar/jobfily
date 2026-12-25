import { addressToCount } from '../../../shared/client-address.js';
import type { Clock } from '../../../shared/clock.js';
import {
  checkMetadataDocument,
  checkRegistration,
  isMetadataDocumentUrl,
} from '../domain/client-metadata.js';
import { sha256 } from '../domain/hash.js';
import { MCP_LIMITS, retryAfterSeconds, windowStart } from '../domain/limits.js';
import { isSecretOf, newSecretOf } from '../domain/tokens.js';
import type { AuthorizationStore } from './ports/authorization-store.js';
import type { ClientMetadataFetcher, McpClients, StoredClient } from './ports/mcp-clients.js';

/** A metadata document is read again after its server's max-age, kept between 5 minutes and a day. */
const MIN_DOCUMENT_SECONDS = 5 * 60;
const MAX_DOCUMENT_SECONDS = 24 * 60 * 60;
/** Registered clients no user connected are deleted after this. */
const UNUSED_CLIENT_MS = 30 * 24 * 60 * 60 * 1000;
/** A metadata document's copy no user connected is deleted this long after it was due for a new read. */
const STALE_DOCUMENT_MS = 24 * 60 * 60 * 1000;

/** Deletes the clients no one connected, so neither registration nor documents fill the table. */
const prune = (clients: McpClients, now: Date) =>
  clients.pruneUnused(
    new Date(now.getTime() - UNUSED_CLIENT_MS),
    new Date(now.getTime() - STALE_DOCUMENT_MS),
  );

/**
 * The client a request names. A client_id that is a metadata document URL (MCP spec: client ID
 * metadata documents, the registration it prefers) is read from that URL, checked, and kept until
 * its server's max-age passes; any other is a client registered here.
 */
export class ResolveClient {
  constructor(
    private readonly clients: McpClients,
    private readonly fetcher: ClientMetadataFetcher,
    private readonly clock: Clock,
  ) {}

  async execute(
    clientId: unknown,
  ): Promise<{ ok: true; client: StoredClient } | { ok: false; description: string }> {
    if (typeof clientId !== 'string') return { ok: false, description: 'client_id is missing' };
    if (isMetadataDocumentUrl(clientId)) return this.fromDocument(clientId);
    if (!isSecretOf('client', clientId)) return { ok: false, description: 'unknown client_id' };
    const client = await this.clients.find(clientId);
    return client?.kind === 'registered'
      ? { ok: true, client }
      : { ok: false, description: 'unknown client_id' };
  }

  private async fromDocument(
    url: string,
  ): Promise<{ ok: true; client: StoredClient } | { ok: false; description: string }> {
    const now = this.clock.now();
    const kept = await this.clients.find(url);
    if (kept?.kind === 'metadata_document' && kept.refreshAfter !== null && kept.refreshAfter > now)
      return { ok: true, client: kept };
    const fetched = await this.fetcher.fetch(url);
    if (!fetched.ok)
      return { ok: false, description: `the client's metadata document could not be read` };
    const checked = checkMetadataDocument(url, fetched.body);
    if (!checked.ok)
      return { ok: false, description: `the client's metadata document: ${checked.description}` };
    const seconds = Math.min(
      MAX_DOCUMENT_SECONDS,
      Math.max(MIN_DOCUMENT_SECONDS, fetched.maxAgeSeconds ?? MIN_DOCUMENT_SECONDS),
    );
    const refreshAfter = new Date(now.getTime() + seconds * 1000);
    // Any https URL can be a client_id, so a new one first clears copies no one connected.
    if (kept === null) await prune(this.clients, now);
    await this.clients.saveDocument(url, checked.client, refreshAfter, now);
    return {
      ok: true,
      client: { id: url, kind: 'metadata_document', refreshAfter, ...checked.client },
    };
  }
}

export type Registration =
  | { kind: 'registered'; client: StoredClient; issuedAt: Date }
  | {
      kind: 'invalid';
      error: 'invalid_client_metadata' | 'invalid_redirect_uri';
      description: string;
    }
  | { kind: 'rate_limited'; retryAfterSeconds: number };

/**
 * Dynamic client registration (RFC 7591), kept for clients that do not use metadata documents (the
 * MCP spec deprecates it in 2026-07-28 but keeps it for them). Every client is public. Limited per IP,
 * and registered clients no user ever connected are deleted after 30 days.
 */
export class RegisterClient {
  constructor(
    private readonly clients: McpClients,
    private readonly store: AuthorizationStore,
    private readonly clock: Clock,
  ) {}

  async execute(request: { body: unknown; ip: string }): Promise<Registration> {
    const now = this.clock.now();
    const limit = MCP_LIMITS.registration;
    const hits = await this.store.count(
      'registration',
      sha256(addressToCount(request.ip)),
      windowStart(now, limit.windowMs),
    );
    if (hits > limit.max)
      return { kind: 'rate_limited', retryAfterSeconds: retryAfterSeconds(now, limit.windowMs) };
    const checked = checkRegistration(request.body);
    if (!checked.ok)
      return { kind: 'invalid', error: checked.error, description: checked.description };
    await prune(this.clients, now);
    const id = newSecretOf('client');
    await this.clients.register(id, checked.client, now);
    return {
      kind: 'registered',
      client: { id, kind: 'registered', refreshAfter: null, ...checked.client },
      issuedAt: now,
    };
  }
}
