-- "Not for me" takes no reason and no note any more (ADR 005): hiding a job is one action, and the
-- hidden jobs list shows the job and when it was hidden. The reason, its CHECK list and the note go,
-- with what existing rows held in them; the rows themselves stay, so every hidden job stays hidden.
alter table hidden_jobs
  drop constraint hidden_jobs_reason_check,
  drop constraint hidden_jobs_note_check,
  drop column reason,
  drop column note;
