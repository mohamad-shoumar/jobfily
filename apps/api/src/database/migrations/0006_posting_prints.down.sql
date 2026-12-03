-- Back to one open job per key. Two open jobs on one key are two openings the pair rule kept
-- apart; going down would have to merge or close one of them, which is a decision, not a schema
-- change. So the step is refused, naming how many keys, until they are closed or merged by hand.
do $$
declare
  shared integer;
begin
  select count(*) into shared from (
    select dedup_key from jobs where status = 'open' group by dedup_key having count(*) > 1) k;
  if shared > 0 then
    raise exception 'cannot go below migration 0006: % dedup key(s) have two or more open jobs; close or merge them first', shared;
  end if;
end
$$;

create unique index jobs_dedup_key_open_key on jobs (dedup_key) where status = 'open';

drop index postings_requisitions_open_idx;
drop index postings_dedup_key_open_idx;
alter table postings
  drop constraint postings_requisitions_size_check,
  drop constraint postings_text_sketch_size_check,
  drop constraint postings_print_whole_check,
  drop column requisitions,
  drop column text_sketch,
  drop column dedup_key;
