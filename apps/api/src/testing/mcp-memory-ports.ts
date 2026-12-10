import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientMetadata } from '../modules/mcp/domain/client-metadata.js';
import type {
  AuthorizationStore,
  FoundToken,
  Grant,
  LimitScope,
  NewCode,
  NewTokens,
  PendingRequest,
  RevokeReason,
  StoredCode,
} from '../modules/mcp/application/ports/authorization-store.js';
import type { Connection, Connections } from '../modules/mcp/application/ports/connections.js';
import type {
  ClientMetadataFetcher,
  FetchedDocument,
  McpClients,
  StoredClient,
} from '../modules/mcp/application/ports/mcp-clients.js';

// In-memory versions of the MCP module's ports, for use-case unit tests. The Postgres versions have
// their own integration tests (modules/mcp/infrastructure/*.int.spec.ts) on real Postgres.

const hex = (b: Buffer) => b.toString('hex');

interface MemoryToken {
  kind: 'access' | 'refresh';
  grantId: string;
  expiresAt: Date;
  usedAt: Date | null;
}

/** One in-memory database for the MCP ports, so a test sees what each use case wrote. */
export class MemoryMcp implements McpClients, AuthorizationStore, Connections {
  clients = new Map<string, StoredClient & { createdAt: Date; writes: number }>();
  requests = new Map<string, PendingRequest>();
  codes = new Map<string, StoredCode>();
  grants: (Grant & { createdAt: Date; revokedReason: RevokeReason | null })[] = [];
  tokens = new Map<string, MemoryToken>();
  hits = new Map<string, number>();

  // McpClients
  async find(id: string): Promise<StoredClient | null> {
    const found = this.clients.get(id);
    if (!found) return null;
    const { createdAt: _c, writes: _w, ...client } = found;
    return { ...client, redirectUris: [...client.redirectUris] };
  }

  async register(id: string, client: ClientMetadata, at: Date): Promise<void> {
    this.clients.set(id, {
      id,
      kind: 'registered',
      refreshAfter: null,
      ...client,
      createdAt: at,
      writes: 1,
    });
  }

  async saveDocument(id: string, client: ClientMetadata, refreshAfter: Date, at: Date) {
    const before = this.clients.get(id);
    this.clients.set(id, {
      id,
      kind: 'metadata_document',
      refreshAfter,
      ...client,
      createdAt: before?.createdAt ?? at,
      writes: (before?.writes ?? 0) + 1,
    });
  }

  async pruneUnused(registeredBefore: Date, documentsDueBefore: Date): Promise<number> {
    let n = 0;
    for (const [id, c] of this.clients) {
      const unused = !this.grants.some((g) => g.clientId === id);
      const old =
        c.kind === 'registered'
          ? c.createdAt < registeredBefore
          : c.refreshAfter !== null && c.refreshAfter < documentsDueBefore;
      if (unused && old) {
        this.clients.delete(id);
        n++;
      }
    }
    return n;
  }

  // AuthorizationStore
  async saveRequest(idHash: Buffer, request: PendingRequest) {
    this.requests.set(hex(idHash), { ...request });
  }

  async findRequest(idHash: Buffer, now: Date) {
    const r = this.requests.get(hex(idHash));
    return r && r.expiresAt > now ? { ...r } : null;
  }

  async takeRequest(idHash: Buffer, now: Date) {
    const r = await this.findRequest(idHash, now);
    this.requests.delete(hex(idHash));
    return r;
  }

  async saveCode(codeHash: Buffer, code: NewCode) {
    this.codes.set(hex(codeHash), { ...code, usedAt: null, grantId: null });
  }

  async findCode(codeHash: Buffer) {
    const c = this.codes.get(hex(codeHash));
    return c ? { ...c } : null;
  }

  async redeemCode(codeHash: Buffer, tokens: NewTokens, now: Date): Promise<string | null> {
    const code = this.codes.get(hex(codeHash));
    if (!code || code.usedAt !== null || code.expiresAt <= now) return null;
    const grantId = randomUUID();
    this.grants.push({
      id: grantId,
      userId: code.userId,
      clientId: code.clientId,
      scopes: [...code.scopes],
      resource: code.resource,
      revokedAt: null,
      revokedReason: null,
      createdAt: now,
    });
    code.usedAt = now;
    code.grantId = grantId;
    this.addTokens(grantId, tokens);
    return grantId;
  }

  private addTokens(grantId: string, t: NewTokens) {
    this.tokens.set(hex(t.accessHash), {
      kind: 'access',
      grantId,
      expiresAt: t.accessExpiresAt,
      usedAt: null,
    });
    this.tokens.set(hex(t.refreshHash), {
      kind: 'refresh',
      grantId,
      expiresAt: t.refreshExpiresAt,
      usedAt: null,
    });
  }

  private found(hash: Buffer, kind: 'access' | 'refresh'): FoundToken | null {
    const t = this.tokens.get(hex(hash));
    if (!t || t.kind !== kind) return null;
    const g = this.grants.find((x) => x.id === t.grantId)!;
    return {
      grant: {
        id: g.id,
        userId: g.userId,
        clientId: g.clientId,
        scopes: [...g.scopes],
        resource: g.resource,
        revokedAt: g.revokedAt,
      },
      expiresAt: t.expiresAt,
      usedAt: t.usedAt,
    };
  }

  async findAccessToken(hash: Buffer) {
    return this.found(hash, 'access');
  }

  async findRefreshToken(hash: Buffer) {
    return this.found(hash, 'refresh');
  }

  async rotateRefreshToken(oldHash: Buffer, grantId: string, tokens: NewTokens, now: Date) {
    const t = this.tokens.get(hex(oldHash));
    if (!t || t.kind !== 'refresh' || t.usedAt !== null || t.grantId !== grantId) return false;
    t.usedAt = now;
    this.addTokens(grantId, tokens);
    return true;
  }

  async revokeGrant(grantId: string, reason: RevokeReason, now: Date) {
    const g = this.grants.find((x) => x.id === grantId);
    if (!g || g.revokedAt !== null) return false;
    g.revokedAt = now;
    g.revokedReason = reason;
    return true;
  }

  async count(scope: LimitScope, keyHash: Buffer, windowStart: Date, by = 1) {
    const key = `${scope}|${hex(keyHash)}|${windowStart.toISOString()}`;
    const n = (this.hits.get(key) ?? 0) + by;
    this.hits.set(key, n);
    return n;
  }

  // Connections
  async list(userId: string, now: Date): Promise<Connection[]> {
    const live = (grantId: string) =>
      [...this.tokens.values()].some(
        (t) => t.grantId === grantId && t.expiresAt > now && t.usedAt === null,
      );
    return this.grants
      .filter((g) => g.userId === userId && g.revokedAt === null)
      .reverse()
      .map((g) => {
        const c = this.clients.get(g.clientId);
        return {
          id: g.id,
          clientId: g.clientId,
          clientKind: c?.kind ?? 'registered',
          clientName: c?.name ?? null,
          scopes: [...g.scopes],
          connectedAt: g.createdAt,
          expired: !live(g.id),
        };
      });
  }

  async revoke(userId: string, connectionId: string, reason: RevokeReason, at: Date) {
    const g = this.grants.find((x) => x.id === connectionId && x.userId === userId);
    return g ? this.revokeGrant(g.id, reason, at) : false;
  }

  async revokeAll(userId: string, reason: RevokeReason, at: Date) {
    for (const [hash, code] of this.codes)
      if (code.userId === userId && code.usedAt === null) this.codes.delete(hash);
    let n = 0;
    for (const g of this.grants)
      if (g.userId === userId && (await this.revokeGrant(g.id, reason, at))) n++;
    return n;
  }
}

const fixtures = join(
  dirname(fileURLToPath(import.meta.url)),
  '../modules/mcp/domain/__fixtures__',
);

/** The real client ID metadata documents (fetched 2026-12-03), by the URL each was fetched from. */
export const RECORDED_DOCUMENTS: Record<string, string> = {
  'https://claude.ai/oauth/mcp-oauth-client-metadata': 'cimd-claude-2026-12-03.json',
  'https://claude.ai/oauth/claude-code-client-metadata': 'cimd-claude-code-2026-12-03.json',
  'https://chatgpt.com/oauth/client.json': 'cimd-chatgpt-2026-12-03.json',
};

/**
 * Stands in for the outside service (the clients' own web sites) with their recorded documents, and
 * the Cache-Control max-age they were served with (300 s). Any other URL fails, as an unreachable one.
 */
export class RecordedMetadataFetcher implements ClientMetadataFetcher {
  fetched: string[] = [];

  async fetch(url: string): Promise<FetchedDocument> {
    this.fetched.push(url);
    const file = RECORDED_DOCUMENTS[url];
    if (!file) return { ok: false, reason: 'unreachable' };
    return {
      ok: true,
      body: JSON.parse(readFileSync(join(fixtures, file), 'utf8')),
      maxAgeSeconds: 300,
    };
  }
}
