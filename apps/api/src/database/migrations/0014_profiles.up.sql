-- The signed-in user's profile (docs/data-model.md, ADR 016): the field they work in, the answers
-- application forms ask, and their CV as the uploaded PDF. Both are per-user tables: user_id
-- references users on delete cascade and is the primary key (data rules 1, 6). Their repositories
-- run on userScoped(db) (data rule 7).

-- One row per user who saved anything. `answers` holds the groups of packages/shared ProfileAnswers
-- (home, contact, citizenships, workCountries, work, background, pay, voluntary, notes); a group
-- never saved is absent, never filled in by default. The field's CHECK list equals FIELDS in
-- packages/shared, compared by a test.
create table profiles (
  user_id      uuid primary key
    constraint profiles_user_id_fkey references users on delete cascade,
  field        text
    constraint profiles_field_check check (field in ('software', 'ai_ml', 'data', 'infrastructure',
      'security', 'quality', 'customer_engineering', 'management')),
  answers      jsonb not null default '{}'
    constraint profiles_answers_check
      check (jsonb_typeof(answers) = 'object' and length(answers::text) <= 32768),
  -- Set once, when the onboarding is finished; never moved later.
  onboarded_at timestamptz,
  created_at   timestamptz not null,
  updated_at   timestamptz not null,
  constraint profiles_updated_at_check check (updated_at >= created_at),
  constraint profiles_onboarded_at_check check (onboarded_at >= created_at)
);

-- One row per user who uploaded a CV: the PDF as uploaded (always application/pdf), its SHA-256 and
-- its size, which must be the content's own. A new upload replaces the row.
create table resumes (
  user_id     uuid primary key
    constraint resumes_user_id_fkey references users on delete cascade,
  file_name   text not null
    constraint resumes_file_name_check check (char_length(file_name) between 1 and 200),
  size_bytes  integer not null
    constraint resumes_size_bytes_check check (size_bytes between 1 and 5242880),
  sha256      bytea not null
    constraint resumes_sha256_check check (octet_length(sha256) = 32),
  content     bytea not null,
  uploaded_at timestamptz not null,
  constraint resumes_content_check check (octet_length(content) = size_bytes)
);
