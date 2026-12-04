-- Back to the print of migration 0006. The prints stored since were made with this migration's
-- requisition formats, which the rule below it does not read, so they are cleared as well: every
-- posting is judged again by the next fetch of its board (pnpm attach-backlog).
drop index postings_opening_title_open_idx;
create index postings_dedup_key_open_idx on postings (dedup_key)
  where closed_at is null and job_id is not null;

update postings
set dedup_key = null, text_sketch = null, requisitions = null, places = null, named_places = null
where dedup_key is not null;

alter table postings
  drop constraint postings_named_places_size_check,
  drop constraint postings_places_size_check,
  drop constraint postings_print_whole_check,
  drop column named_places,
  drop column places,
  add constraint postings_print_whole_check check (
    (dedup_key is null) = (text_sketch is null) and (dedup_key is null) = (requisitions is null));
