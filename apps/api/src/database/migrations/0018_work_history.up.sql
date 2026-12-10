-- The jobs and schools application forms ask for (docs/data-model.md, ADR 016): one list per user,
-- replaced whole. `work` and `education` hold packages/shared WorkEntry and EducationEntry rows.
create table work_histories (
  user_id    uuid primary key
    constraint work_histories_user_id_fkey references users on delete cascade,
  work       jsonb not null default '[]'
    constraint work_histories_work_check
      check (jsonb_typeof(work) = 'array' and length(work::text) <= 262144),
  education  jsonb not null default '[]'
    constraint work_histories_education_check
      check (jsonb_typeof(education) = 'array' and length(education::text) <= 65536),
  updated_at timestamptz not null
);
