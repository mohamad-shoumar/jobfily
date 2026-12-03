import type { ClientMetadata } from '../../domain/client-metadata.js';

/** How a client got its id: registered here (RFC 7591), or its own metadata document URL. */
export type ClientKind = 'registered' | 'metadata_document';

export interface StoredClient extends ClientMetadata {
  id: string;
  kind: ClientKind;
  /** A metadata document's copy is read again after this; null for a registered client. */
  refreshAfter: Date | null;
}

/** Port: the clients (shared, no user in them). */
export interface McpClients {
  find(id: string): Promise<StoredClient | null>;
  /** Registers a client under a new id. */
  register(id: string, client: ClientMetadata, at: Date): Promise<void>;
  /**
   * Keeps a metadata document's copy: written only when something differs from the stored row
   * (data rule 3), and its next read time.
   */
  saveDocument(id: string, client: ClientMetadata, refreshAfter: Date, at: Date): Promise<void>;
  /** Deletes registered clients made before `before` that no user ever connected. */
  pruneRegistered(before: Date): Promise<number>;
}

/** What fetching a client ID metadata document gave. */
export type FetchedDocument =
  { ok: true; body: unknown; maxAgeSeconds: number | null } | { ok: false; reason: string };

/**
 * Port: reads a client ID metadata document from its URL (an outside service). The adapter refuses
 * anything but a public https host, follows no redirect, and caps time and size.
 */
export interface ClientMetadataFetcher {
  fetch(url: string): Promise<FetchedDocument>;
}
