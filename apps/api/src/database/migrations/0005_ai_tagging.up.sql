-- Tags per posting, and the catalog AI's daily spend (ADR 012, docs/data-model.md).
-- CHECK lists equal the constants in modules/catalog/domain (taxonomy.ts, tagger/routing.ts,
-- tagger/stored-tags.ts); a test compares them. "Not stated" is NULL (or an empty list), never a string.

-- One row per posting: its tags as last read, and how they were made. The daily fetch writes the
-- code rules' tags for each new or changed posting; the queued AI tagger then rewrites the row, only
-- while the posting's content_hash still equals the one it read, and only when something differs
-- (data rule 3). A posting that is not a developer job keeps only its role tag, so the row stays small.
create table posting_tags (
  posting_id         bigint primary key
    constraint posting_tags_posting_id_fkey references postings on delete cascade,
  -- The posting's content_hash these tags were read from.
  content_hash       text not null,
  role               text
    constraint posting_tags_role_check check (role in (
      'software_engineer', 'backend', 'frontend', 'full_stack', 'mobile', 'ai_engineer',
      'ml_researcher', 'data', 'devops_platform_sre', 'security', 'qa_test', 'embedded',
      'solutions_fde', 'engineering_manager', 'not_developer')),
  level              text
    constraint posting_tags_level_check check (level in ('entry', 'mid', 'senior', 'staff_plus')),
  years_min          smallint
    constraint posting_tags_years_min_check check (years_min between 0 and 60),
  arrangement        text
    constraint posting_tags_arrangement_check check (arrangement in ('remote', 'hybrid', 'onsite')),
  countries          text[] not null default '{}',
  skills             text[] not null default '{}',
  -- The posting's words behind each tag: one key per tag, and skills as {name: words}.
  evidence           jsonb not null default '{}'
    constraint posting_tags_evidence_object_check check (jsonb_typeof(evidence) = 'object'),
  -- 'code-v1' for the code rules alone, else the AI tagger's version (rules + model + prompt).
  tagger_version     text not null,
  -- How the model read the posting; null when no model read it.
  ai_path            text
    constraint posting_tags_ai_path_check check (ai_path in (
      'full_read', 'title_check_then_full_read', 'title_check_only')),
  -- Per field: 'model', 'code' or 'not_stated'.
  ai_sources         jsonb
    constraint posting_tags_ai_sources_object_check check (jsonb_typeof(ai_sources) = 'object'),
  -- Why the model's tags were not used, with a short reason (never the prompt or the reply).
  ai_fallback        text
    constraint posting_tags_ai_fallback_check check (ai_fallback in (
      'model_error', 'invalid_reply', 'over_cap')),
  ai_fallback_detail text,
  tagged_at          timestamptz not null,
  constraint posting_tags_fallback_detail_check
    check ((ai_fallback is null) = (ai_fallback_detail is null))
);

-- The catalog model's spend, one row per posting read (its title check and full read together), by
-- UTC day. A worker reserves an amount before it calls the model and settles the reported cost after;
-- an unsettled reservation counts at its reserved amount, so a crashed call still counts against the
-- day. The daily cap is checked and the reservation written under one per-day lock.
create table catalog_ai_spend (
  id                  bigint generated always as identity primary key,
  day                 date not null,
  posting_id          bigint
    constraint catalog_ai_spend_posting_id_fkey references postings on delete set null,
  reserved_usd        numeric(12, 6) not null
    constraint catalog_ai_spend_reserved_usd_check check (reserved_usd >= 0),
  -- What the calls cost at API list price, as the provider reported it; null until settled.
  cost_usd            numeric(12, 6)
    constraint catalog_ai_spend_cost_usd_check check (cost_usd >= 0),
  calls               smallint not null default 0
    constraint catalog_ai_spend_calls_check check (calls >= 0),
  input_tokens        integer not null default 0
    constraint catalog_ai_spend_input_tokens_check check (input_tokens >= 0),
  cached_input_tokens integer not null default 0
    constraint catalog_ai_spend_cached_tokens_check
      check (cached_input_tokens >= 0 and cached_input_tokens <= input_tokens),
  output_tokens       integer not null default 0
    constraint catalog_ai_spend_output_tokens_check check (output_tokens >= 0),
  reserved_at         timestamptz not null,
  settled_at          timestamptz,
  constraint catalog_ai_spend_settled_check check ((cost_usd is null) = (settled_at is null))
);
create index catalog_ai_spend_day_idx on catalog_ai_spend (day);
