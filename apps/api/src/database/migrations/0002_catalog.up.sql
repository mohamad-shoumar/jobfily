-- The shared job catalog (docs/data-model.md, data rules 2-6).
-- CHECK lists equal the constants in modules/catalog/domain/taxonomy.ts; a test compares them.
-- "Not stated" is NULL, never a string, so a CHECK list never holds 'not_stated'.

create table companies (
  id         bigint generated always as identity primary key,
  name       text not null,
  domain     text,
  created_at timestamptz not null default now()
);
create index companies_name_idx on companies (name);

-- A company's page on one ATS. Boards are never deleted: a board that stops answering becomes 'dead'.
create table boards (
  id              bigint generated always as identity primary key,
  company_id      bigint not null references companies on delete restrict,
  ats             text not null
    constraint boards_ats_check check (ats in ('greenhouse', 'ashby', 'lever', 'workable')),
  slug            text not null,
  state           text not null default 'candidate'
    constraint boards_state_check check (state in ('candidate', 'active', 'dead')),
  -- The fetch is recorded here, once per board, instead of a daily last_seen on every posting (rule 3).
  last_fetched_at timestamptz,
  created_at      timestamptz not null default now(),
  constraint boards_ats_slug_key unique (ats, slug)
);
create index boards_company_id_idx on boards (company_id);

-- One opening. Two boards' postings of one opening share one job (rule 2).
create table jobs (
  id             bigint generated always as identity primary key,
  company_id     bigint not null references companies on delete restrict,
  title          text not null,
  role           text not null
    constraint jobs_role_check check (role in (
      'software_engineer', 'backend', 'frontend', 'full_stack', 'mobile', 'ai_engineer',
      'ml_researcher', 'data', 'devops_platform_sre', 'security', 'qa_test', 'embedded',
      'solutions_fde', 'engineering_manager')),
  level          text
    constraint jobs_level_check check (level in ('entry', 'mid', 'senior', 'staff_plus')),
  years_min      smallint
    constraint jobs_years_min_check check (years_min between 0 and 60),
  arrangement    text
    constraint jobs_arrangement_check check (arrangement in ('remote', 'hybrid', 'onsite')),
  countries      text[] not null default '{}',
  -- Written from skills[] by one function; positions are skills.bit (rule 4).
  skill_bits     bit(320) not null default repeat('0', 320)::bit(320),
  skills         text[] not null default '{}',
  title_words    text[] not null default '{}',
  -- Both are deleted when the job closes (the retention rule).
  excerpt        text
    constraint jobs_excerpt_length_check check (char_length(excerpt) <= 280),
  description    text,
  posted_at      timestamptz,
  status         text not null default 'open'
    constraint jobs_status_check check (status in ('open', 'closed')),
  -- The posting's words behind each tag, one key per tag.
  evidence       jsonb not null default '{}'
    constraint jobs_evidence_object_check check (jsonb_typeof(evidence) = 'object'),
  tagger_version text not null,
  dedup_key      text not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint jobs_closed_has_no_text_check
    check (status <> 'closed' or (description is null and excerpt is null))
);
create unique index jobs_dedup_key_open_key on jobs (dedup_key) where status = 'open';
create index jobs_role_level_open_idx on jobs (role, level) where status = 'open';
create index jobs_countries_open_idx on jobs using gin (countries) where status = 'open';
create index jobs_posted_at_open_idx on jobs (posted_at) where status = 'open';
create index jobs_company_id_idx on jobs (company_id);

-- Every posting seen on a board, developer or not. A non-developer posting keeps only this
-- small row, so the daily fetch doesn't judge it again unless its content_hash changes.
-- No last_seen: a posting is rewritten only when it changes or closes (rule 3).
create table postings (
  id             bigint generated always as identity primary key,
  board_id       bigint not null
    constraint postings_board_id_fkey references boards on delete restrict,
  external_id    text not null,
  url            text not null,
  content_hash   text not null,
  verdict        text not null
    constraint postings_verdict_check check (verdict in ('developer', 'not_developer')),
  verdict_reason text not null,
  job_id         bigint
    constraint postings_job_id_fkey references jobs on delete restrict,
  first_seen     timestamptz not null default now(),
  closed_at      timestamptz,
  constraint postings_board_external_id_key unique (board_id, external_id),
  constraint postings_job_only_if_developer_check
    check (verdict = 'developer' or job_id is null)
);
create index postings_job_id_idx on postings (job_id) where job_id is not null;

-- Skill positions in jobs.skill_bits are fixed forever (rule 4): a skill's bit never changes and
-- a skill row is never deleted (set retired_at), so a unique bit is never reused.
create table skills (
  id         bigint generated always as identity primary key,
  name       text not null constraint skills_name_key unique,
  aliases    text[] not null default '{}',
  "bit"      smallint not null
    constraint skills_bit_key unique
    constraint skills_bit_range_check check ("bit" between 0 and 319),
  retired_at timestamptz,
  created_at timestamptz not null default now()
);

create function skills_bit_is_fixed() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'skill % (bit %) cannot be deleted: set retired_at so its bit is never reused',
      old.name, old."bit";
  end if;
  raise exception 'skill % keeps bit % forever; it cannot become %', old.name, old."bit", new."bit";
end
$$;
create trigger skills_never_deleted
  before delete on skills
  for each row execute function skills_bit_is_fixed();
create trigger skills_bit_never_changes
  before update of "bit" on skills
  for each row when (old."bit" is distinct from new."bit")
  execute function skills_bit_is_fixed();

-- How rare each title word is; sent with the shortlist query instead of looked up per row.
create table title_word_weights (
  word       text primary key,
  weight     real not null constraint title_word_weights_weight_check check (weight >= 0),
  updated_at timestamptz not null default now()
);
