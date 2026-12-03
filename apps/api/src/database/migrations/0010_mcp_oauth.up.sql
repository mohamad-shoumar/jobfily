-- The MCP server's authorization server (ADR 014, docs/data-model.md): clients, consent requests,
-- authorization codes, connections (grants) and their tokens, and rate-limit windows. No secret is
-- stored as itself: a consent request id, a code and each token are kept only as SHA-256 hashes
-- (32 bytes). Per-user tables reference users on delete cascade and have an index led by user_id
-- (data rules 1, 6); deleting a user deletes their codes and connections, and with each connection its
-- tokens.

-- One row per client: registered here (RFC 7591; id 'jfm_' + 22 characters), or a client ID metadata
-- document (the id is the document's https URL), kept as read and read again after refresh_after.
-- Shared data: no user in it.
create table mcp_clients (
  id            text primary key
    constraint mcp_clients_id_check check (
      id ~ '^jfm_[A-Za-z0-9_-]{22}$' or (id ~ '^https://' and length(id) <= 500)),
  kind          text not null
    constraint mcp_clients_kind_check check (kind in ('registered', 'metadata_document')),
  -- The name the client gives (null when it gave none), shown on the consent page.
  name          text
    constraint mcp_clients_name_check check (length(name) between 1 and 100),
  uri           text
    constraint mcp_clients_uri_check check (uri ~ '^https://' and length(uri) <= 500),
  redirect_uris text[] not null
    constraint mcp_clients_redirect_uris_check check (
      cardinality(redirect_uris) between 1 and 10 and array_position(redirect_uris, null) is null),
  created_at    timestamptz not null,
  refresh_after timestamptz,
  constraint mcp_clients_kind_id_check check (
    (kind = 'registered') = (id like 'jfm\_%')
    and (kind = 'metadata_document') = (refresh_after is not null))
);
-- Registered clients no user connected are pruned by age.
create index mcp_clients_registered_created_at_idx on mcp_clients (created_at)
  where kind = 'registered';

-- One row per authorization request waiting on the consent page: no user yet. Used up (deleted) by
-- the user's answer; 10 minutes at most.
create table mcp_authorization_requests (
  id_hash        bytea primary key
    constraint mcp_authorization_requests_id_hash_check check (octet_length(id_hash) = 32),
  client_id      text not null
    constraint mcp_authorization_requests_client_id_fkey references mcp_clients on delete cascade,
  redirect_uri   text not null,
  code_challenge text not null
    constraint mcp_authorization_requests_code_challenge_check
      check (code_challenge ~ '^[A-Za-z0-9._~-]{43,128}$'),
  scopes         text[] not null
    constraint mcp_authorization_requests_scopes_check check (
      cardinality(scopes) >= 1 and array_position(scopes, null) is null
      and scopes <@ array['shortlist:read', 'shortlist:write']::text[]),
  resource       text not null,
  state          text
    constraint mcp_authorization_requests_state_check check (length(state) <= 1000),
  created_at     timestamptz not null,
  expires_at     timestamptz not null,
  constraint mcp_authorization_requests_expiry_check
    check (expires_at > created_at and expires_at <= created_at + interval '10 minutes')
);
create index mcp_authorization_requests_expires_at_idx on mcp_authorization_requests (expires_at);

-- One user's connection to one client: what they agreed to on the consent page, and the family of
-- tokens issued under it. Revoking it ends every one of its tokens at once.
create table mcp_grants (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null
    constraint mcp_grants_user_id_fkey references users on delete cascade,
  client_id      text not null
    constraint mcp_grants_client_id_fkey references mcp_clients on delete cascade,
  scopes         text[] not null
    constraint mcp_grants_scopes_check check (
      cardinality(scopes) >= 1 and array_position(scopes, null) is null
      and scopes <@ array['shortlist:read', 'shortlist:write']::text[]),
  -- The resource its tokens are bound to (RFC 8707): this server's MCP endpoint when it was issued.
  resource       text not null,
  created_at     timestamptz not null,
  revoked_at     timestamptz,
  revoked_reason text
    constraint mcp_grants_revoked_reason_check check (revoked_reason in ('user',
      'logout_everywhere', 'refresh_reuse', 'code_reuse', 'token_revoked')),
  constraint mcp_grants_revoked_check
    check ((revoked_at is null) = (revoked_reason is null) and revoked_at >= created_at)
);
create index mcp_grants_user_id_idx on mcp_grants (user_id, created_at);
create index mcp_grants_client_id_idx on mcp_grants (client_id);

-- One row per authorization code: bound to the user who approved, the client, the redirect URI, the
-- PKCE challenge, the scopes and the resource. Single use, a minute; kept (used) until it expires, so a
-- second use is recognised and revokes the connection the first one made.
create table mcp_authorization_codes (
  code_hash      bytea primary key
    constraint mcp_authorization_codes_code_hash_check check (octet_length(code_hash) = 32),
  user_id        uuid not null
    constraint mcp_authorization_codes_user_id_fkey references users on delete cascade,
  client_id      text not null
    constraint mcp_authorization_codes_client_id_fkey references mcp_clients on delete cascade,
  redirect_uri   text not null,
  code_challenge text not null
    constraint mcp_authorization_codes_code_challenge_check
      check (code_challenge ~ '^[A-Za-z0-9._~-]{43,128}$'),
  scopes         text[] not null
    constraint mcp_authorization_codes_scopes_check check (
      cardinality(scopes) >= 1 and array_position(scopes, null) is null
      and scopes <@ array['shortlist:read', 'shortlist:write']::text[]),
  resource       text not null,
  created_at     timestamptz not null,
  expires_at     timestamptz not null,
  used_at        timestamptz,
  grant_id       uuid
    constraint mcp_authorization_codes_grant_id_fkey references mcp_grants on delete set null,
  constraint mcp_authorization_codes_expiry_check
    check (expires_at > created_at and expires_at <= created_at + interval '10 minutes'),
  constraint mcp_authorization_codes_used_check check (used_at >= created_at)
);
create index mcp_authorization_codes_user_id_idx on mcp_authorization_codes (user_id, created_at);
create index mcp_authorization_codes_expires_at_idx on mcp_authorization_codes (expires_at);

-- One row per access or refresh token, by the SHA-256 of the token. A refresh token is used once
-- (used_at) and kept until it expires, so its reuse is recognised and revokes the connection. The
-- tokens belong to a connection and go with it; they hold no user id of their own.
create table mcp_tokens (
  token_hash bytea primary key
    constraint mcp_tokens_token_hash_check check (octet_length(token_hash) = 32),
  grant_id   uuid not null
    constraint mcp_tokens_grant_id_fkey references mcp_grants on delete cascade,
  kind       text not null
    constraint mcp_tokens_kind_check check (kind in ('access', 'refresh')),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  used_at    timestamptz,
  constraint mcp_tokens_expiry_check check (
    expires_at > created_at
    and expires_at <= created_at + case kind when 'access' then interval '1 hour'
                                             else interval '30 days' end),
  constraint mcp_tokens_used_check check (used_at is null or (kind = 'refresh' and used_at >= created_at))
);
create index mcp_tokens_grant_id_idx on mcp_tokens (grant_id, expires_at);

-- Requests counted in fixed windows, so the limits hold across api instances: per connection (the key
-- is the SHA-256 of the grant id) and client registrations per IP (the SHA-256 of the IP).
create table mcp_rate_limits (
  scope        text not null
    constraint mcp_rate_limits_scope_check check (scope in ('connection', 'registration')),
  key_hash     bytea not null
    constraint mcp_rate_limits_key_hash_check check (octet_length(key_hash) = 32),
  window_start timestamptz not null,
  hits         integer not null
    constraint mcp_rate_limits_hits_check check (hits > 0),
  constraint mcp_rate_limits_pkey primary key (scope, key_hash, window_start)
);
create index mcp_rate_limits_window_start_idx on mcp_rate_limits (window_start);
