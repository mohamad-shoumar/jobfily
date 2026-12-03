-- Sign-in (ADR 009, docs/data-model.md): users, how each signs in, sessions, email links, Google
-- attempts and sign-in rate limits. Only hashes of secrets are stored: a session cookie's token, the
-- secret half of an email link and a Google attempt's state are SHA-256 hashes (32 bytes).
-- Per-user tables reference users on delete cascade and have an index led by user_id (data rules 1, 6).

-- One row per person. The id is random, so it says nothing about how many users there are.
create table users (
  id         uuid primary key default gen_random_uuid(),
  -- Trimmed and lower case, so one address is never two users.
  email      text not null
    constraint users_email_check
      check (email = lower(btrim(email)) and position('@' in email) > 1 and length(email) <= 254),
  created_at timestamptz not null default now(),
  constraint users_email_key unique (email)
);

-- How a user signs in: Google (subject = Google's `sub`) or an email link (subject = the email).
create table user_identities (
  id         bigint generated always as identity primary key,
  user_id    uuid not null
    constraint user_identities_user_id_fkey references users on delete cascade,
  provider   text not null
    constraint user_identities_provider_check check (provider in ('google', 'email')),
  subject    text not null,
  created_at timestamptz not null default now(),
  constraint user_identities_provider_subject_key unique (provider, subject)
);
create index user_identities_user_id_idx on user_identities (user_id);

-- One row per signed-in browser. The cookie holds a random 32-byte token; this row holds its hash.
-- expires_at slides forward with use (written at most once an hour, data rule 3) and never passes
-- absolute_expires_at, at most 30 days after sign-in.
create table sessions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null
    constraint sessions_user_id_fkey references users on delete cascade,
  token_hash          bytea not null
    constraint sessions_token_hash_check check (octet_length(token_hash) = 32),
  created_at          timestamptz not null,
  last_seen_at        timestamptz not null,
  expires_at          timestamptz not null,
  absolute_expires_at timestamptz not null,
  revoked_at          timestamptz,
  constraint sessions_token_hash_key unique (token_hash),
  constraint sessions_last_seen_check check (last_seen_at >= created_at),
  constraint sessions_expiry_check check (
    expires_at <= absolute_expires_at
    and absolute_expires_at > created_at
    and absolute_expires_at <= created_at + interval '30 days'),
  constraint sessions_revoked_at_check check (revoked_at >= created_at)
);
create index sessions_user_id_idx on sessions (user_id, created_at);

-- One row per email link sent. The link carries a selector (looked up) and a secret verifier
-- (compared in constant time with its stored hash). Single use, 15 minutes. An email link signs in
-- or signs up, so a row may name an email no user has yet; it has no user_id, and account deletion
-- removes the rows for the user's email.
create table email_sign_in_tokens (
  id            bigint generated always as identity primary key,
  selector      text not null,
  verifier_hash bytea not null
    constraint email_sign_in_tokens_verifier_hash_check check (octet_length(verifier_hash) = 32),
  email         text not null
    constraint email_sign_in_tokens_email_check
      check (email = lower(btrim(email)) and position('@' in email) > 1 and length(email) <= 254),
  created_at    timestamptz not null,
  expires_at    timestamptz not null,
  used_at       timestamptz,
  constraint email_sign_in_tokens_selector_key unique (selector),
  constraint email_sign_in_tokens_expiry_check
    check (expires_at > created_at and expires_at <= created_at + interval '15 minutes'),
  constraint email_sign_in_tokens_used_at_check check (used_at >= created_at)
);
create index email_sign_in_tokens_email_idx on email_sign_in_tokens (email);
create index email_sign_in_tokens_expires_at_idx on email_sign_in_tokens (expires_at);

-- One row per "Continue with Google" not yet finished: the hash of the state (the browser holds the
-- state in a short-lived cookie), the nonce the ID token must carry and the PKCE verifier. Taken
-- (deleted) by the callback, so each is used once; 10 minutes at most.
create table google_sign_in_attempts (
  state_hash    bytea primary key
    constraint google_sign_in_attempts_state_hash_check check (octet_length(state_hash) = 32),
  nonce         text not null,
  code_verifier text not null,
  created_at    timestamptz not null,
  expires_at    timestamptz not null,
  constraint google_sign_in_attempts_expiry_check
    check (expires_at > created_at and expires_at <= created_at + interval '10 minutes')
);
create index google_sign_in_attempts_expires_at_idx on google_sign_in_attempts (expires_at);

-- Email-link requests counted per email and per IP, in fixed windows, so the limit holds across
-- api instances. The key is a SHA-256 of the email or the IP, never the value itself.
create table sign_in_rate_limits (
  scope        text not null
    constraint sign_in_rate_limits_scope_check check (scope in ('email', 'ip')),
  key_hash     bytea not null
    constraint sign_in_rate_limits_key_hash_check check (octet_length(key_hash) = 32),
  window_start timestamptz not null,
  hits         integer not null
    constraint sign_in_rate_limits_hits_check check (hits > 0),
  constraint sign_in_rate_limits_pkey primary key (scope, key_hash, window_start)
);
create index sign_in_rate_limits_window_start_idx on sign_in_rate_limits (window_start);
