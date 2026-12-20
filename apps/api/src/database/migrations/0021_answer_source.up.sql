-- Where an answer for all jobs was saved from (docs/data-model.md, ADR 018): the job of the form the
-- user typed it on, and that job's company as it was named then. Both or neither: an answer saved on
-- the web app, or before this migration, came from no form. Jobs are never deleted, so the job is a
-- plain foreign key. The extension never fills such an answer at another company when its text names
-- this one.
alter table saved_answers
  add column source_job_id bigint
    constraint saved_answers_source_job_id_fkey references jobs,
  add column source_company text
    constraint saved_answers_source_company_check check (length(source_company) between 1 and 300),
  add constraint saved_answers_source_check
    check ((source_job_id is null) = (source_company is null));
