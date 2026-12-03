-- The signed-in user's shortlist (docs/data-model.md, ADR 005): one saved set of filters per user,
-- and the jobs they marked "not for me". Both are per-user tables: user_id references users on
-- delete cascade, and the primary key leads with user_id (data rules 1, 6). Their repositories run
-- on userScoped(db) (data rule 7).

-- One row per user: the filters GET /me/shortlist reads (packages/shared SavedFilters). The CHECK
-- lists equal the catalog's vocabularies (modules/catalog/domain/taxonomy.ts), compared by a test.
-- Skills are the skill registry's names, resolved when saved; the ranking turns them into bits on
-- each request, so a later change to the registry needs no rewrite here.
create table saved_filters (
  user_id            uuid primary key
    constraint saved_filters_user_id_fkey references users on delete cascade,
  -- Data rule 8: a shortlist needs one role at least.
  roles              text[] not null
    constraint saved_filters_roles_check check (
      cardinality(roles) between 1 and 14
      and array_position(roles, null) is null
      and roles <@ array['software_engineer', 'backend', 'frontend', 'full_stack', 'mobile',
                         'ai_engineer', 'ml_researcher', 'data', 'devops_platform_sre',
                         'security', 'qa_test', 'embedded', 'solutions_fde',
                         'engineering_manager']::text[]),
  levels             text[] not null default '{}'
    constraint saved_filters_levels_check check (
      array_position(levels, null) is null
      and levels <@ array['entry', 'mid', 'senior', 'staff_plus']::text[]),
  -- ISO 3166-1 alpha-2 codes, upper case.
  countries          text[] not null default '{}'
    constraint saved_filters_countries_check check (
      cardinality(countries) <= 250
      and array_position(countries, null) is null
      and array_to_string(countries, ',') ~ '^([A-Z]{2}(,[A-Z]{2})*)?$'),
  remote             boolean not null default false,
  arrangements       text[] not null default '{}'
    constraint saved_filters_arrangements_check check (
      array_position(arrangements, null) is null
      and arrangements <@ array['remote', 'hybrid', 'onsite']::text[]),
  skills             text[] not null default '{}'
    constraint saved_filters_skills_check check (
      cardinality(skills) <= 50 and array_position(skills, null) is null),
  -- Null: the api's default window, the last 30 days (data rule 8).
  posted_within_days smallint
    constraint saved_filters_posted_within_days_check check (posted_within_days between 1 and 365),
  created_at         timestamptz not null,
  updated_at         timestamptz not null,
  constraint saved_filters_updated_at_check check (updated_at >= created_at)
);

-- One row per job a user marked "not for me": GET /me/shortlist never shows it to them again. The
-- reason is a short fixed list (modules/shortlist/domain/hidden-jobs.ts), with an optional note.
-- Jobs are never deleted (a closed job keeps its row), so the job reference is a plain foreign key.
create table hidden_jobs (
  user_id    uuid not null
    constraint hidden_jobs_user_id_fkey references users on delete cascade,
  job_id     bigint not null
    constraint hidden_jobs_job_id_fkey references jobs on delete cascade,
  reason     text not null
    constraint hidden_jobs_reason_check check (reason in ('wrong_role', 'wrong_level',
      'wrong_place', 'wrong_stack', 'company', 'other')),
  note       text
    constraint hidden_jobs_note_check check (length(note) between 1 and 500),
  created_at timestamptz not null,
  constraint hidden_jobs_pkey primary key (user_id, job_id)
);
