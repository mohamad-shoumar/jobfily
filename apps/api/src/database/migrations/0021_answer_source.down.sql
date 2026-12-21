alter table saved_answers
  drop constraint saved_answers_source_check,
  drop column source_company,
  drop column source_job_id;
