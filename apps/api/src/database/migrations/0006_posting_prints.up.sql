-- One job per opening, decided by the pair rule (data rule 2, eval 5, ADR 013). Each developer
-- posting keeps what the rule compares (modules/catalog/domain/dedup/same-opening.ts): its dedup key,
-- a sketch of its text (at most 512 hashes, 2 KB) and its requisition numbers, each as
-- "company|id" (at most 5). The three are set together, by the attach step, and are null on a
-- posting attached before this migration: the catalog keeps no posting text, so the next fetch of
-- its board fills them in and judges its job again (pnpm attach-backlog queues those fetches).
alter table postings
  add column dedup_key text,
  add column text_sketch integer[],
  add column requisitions text[],
  add constraint postings_print_whole_check check (
    (dedup_key is null) = (text_sketch is null) and (dedup_key is null) = (requisitions is null)),
  add constraint postings_text_sketch_size_check check (cardinality(text_sketch) <= 512),
  add constraint postings_requisitions_size_check check (cardinality(requisitions) <= 5);

-- One key may now hold two open jobs: two openings with one title and place on one board (eval 5).
-- What keeps one opening to one job is the attach step's lock per company, held by every
-- transaction that attaches a posting or closes a job of that company (attach-jobs.ts).
drop index jobs_dedup_key_open_key;

-- How the attach step finds a posting's candidate jobs: the open postings on a job with its key,
-- or with one of its requisitions.
create index postings_dedup_key_open_idx on postings (dedup_key)
  where closed_at is null and job_id is not null;
create index postings_requisitions_open_idx on postings using gin (requisitions)
  where closed_at is null and job_id is not null;
