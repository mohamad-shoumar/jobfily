-- The tracker (docs/data-model.md): one card per job a user saved or applied to. A per-user table:
-- user_id references users on delete cascade and leads the primary key (data rules 1, 6); its
-- repository runs on userScoped(db) (data rule 7). The CHECK lists equal packages/shared
-- (APPLICATION_STAGES, CLOSED_REASONS, APPLIED_HOW), compared by a test.
create table applications (
  user_id          uuid not null
    constraint applications_user_id_fkey references users on delete cascade,
  -- Jobs are never deleted (a closed job keeps its row).
  job_id           bigint not null
    constraint applications_job_id_fkey references jobs,
  stage            text not null
    constraint applications_stage_check check (stage in ('saved', 'applied', 'interviewing',
      'offer', 'rejected', 'closed')),
  closed_reason    text
    constraint applications_closed_reason_check check (closed_reason in ('no_reply', 'job_closed',
      'not_interested')),
  saved_at         timestamptz not null,
  -- When it was first applied to, and how that was learned. Kept when the card moves on,
  -- cleared when it goes back to saved.
  applied_at       timestamptz,
  applied_how      text
    constraint applications_applied_how_check check (applied_how in ('extension', 'by_hand',
      'assistant')),
  stage_changed_at timestamptz not null,
  constraint applications_pkey primary key (user_id, job_id),
  constraint applications_closed_check check ((stage = 'closed') = (closed_reason is not null)),
  constraint applications_applied_check check ((applied_at is null) = (applied_how is null)),
  constraint applications_applied_stage_check check (stage <> 'applied' or applied_at is not null),
  constraint applications_times_check check (applied_at >= saved_at and stage_changed_at >= saved_at)
);

-- The worker closes Applied cards nothing has changed on for 30 days.
create index applications_applied_idx on applications (stage_changed_at) where stage = 'applied';
