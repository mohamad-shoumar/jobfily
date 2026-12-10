-- Autofill (docs/data-model.md, ADR 018): the answers a user agreed to save, and how the last fill of
-- each job's form went. All per-user tables (data rules 1, 6, 7). `question_key` is questionKey() of
-- packages/shared, so one question asked twice is one row.

-- Answers for any job's form.
create table saved_answers (
  user_id      uuid not null
    constraint saved_answers_user_id_fkey references users on delete cascade,
  question_key text not null
    constraint saved_answers_question_key_check check (length(question_key) between 1 and 500),
  question     text not null
    constraint saved_answers_question_check check (length(question) between 1 and 1000),
  answer       text not null
    constraint saved_answers_answer_check check (length(answer) between 1 and 5000),
  updated_at   timestamptz not null,
  constraint saved_answers_pkey primary key (user_id, question_key)
);

-- Answers about one company, kept with that job's card: they fill no other job's form, and go when
-- the card goes.
create table application_answers (
  user_id      uuid not null
    constraint application_answers_user_id_fkey references users on delete cascade,
  job_id       bigint not null,
  question_key text not null
    constraint application_answers_question_key_check check (length(question_key) between 1 and 500),
  question     text not null
    constraint application_answers_question_check check (length(question) between 1 and 1000),
  answer       text not null
    constraint application_answers_answer_check check (length(answer) between 1 and 5000),
  updated_at   timestamptz not null,
  constraint application_answers_pkey primary key (user_id, job_id, question_key),
  constraint application_answers_application_fkey foreign key (user_id, job_id)
    references applications (user_id, job_id) on delete cascade
);

-- The last fill of a job's form. `needs_you` lists the questions left for the user; `questions` the
-- form's questions as the extension saw them (packages/shared FormQuestion). The CHECK lists equal
-- AUTOFILL_STATES and AUTOFILL_FAILURES in packages/shared, compared by a test.
create table autofill_runs (
  user_id    uuid not null
    constraint autofill_runs_user_id_fkey references users on delete cascade,
  job_id     bigint not null,
  state      text not null
    constraint autofill_runs_state_check check (state in ('filling', 'needs_check', 'filled',
      'failed')),
  failure    text
    constraint autofill_runs_failure_check check (failure in ('job_closed', 'no_form',
      'sign_in_needed', 'timed_out', 'no_access', 'tab_closed', 'unexpected')),
  filled     smallint not null
    constraint autofill_runs_filled_check check (filled between 0 and 1000),
  total      smallint not null
    constraint autofill_runs_total_check check (total between 0 and 1000),
  needs_you  jsonb not null default '[]'
    constraint autofill_runs_needs_you_check
      check (jsonb_typeof(needs_you) = 'array' and length(needs_you::text) <= 131072),
  questions  jsonb not null default '[]'
    constraint autofill_runs_questions_check
      check (jsonb_typeof(questions) = 'array' and length(questions::text) <= 1048576),
  started_at timestamptz not null,
  updated_at timestamptz not null,
  constraint autofill_runs_pkey primary key (user_id, job_id),
  constraint autofill_runs_application_fkey foreign key (user_id, job_id)
    references applications (user_id, job_id) on delete cascade,
  constraint autofill_runs_failed_check check ((state = 'failed') = (failure is not null)),
  constraint autofill_runs_counts_check check (filled <= total),
  constraint autofill_runs_times_check check (updated_at >= started_at)
);
