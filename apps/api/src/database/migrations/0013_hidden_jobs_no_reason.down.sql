-- Back to migration 0009's columns. The reasons and notes dropped by the up migration are gone, so
-- every row gets the reason 'other' and no note; the default is removed afterwards, as in 0009.
alter table hidden_jobs
  add column reason text not null default 'other'
    constraint hidden_jobs_reason_check check (reason in ('wrong_role', 'wrong_level',
      'wrong_place', 'wrong_stack', 'company', 'other')),
  add column note text
    constraint hidden_jobs_note_check check (length(note) between 1 and 500);
alter table hidden_jobs alter column reason drop default;
