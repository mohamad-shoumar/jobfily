-- One opening listed in several places (data rule 2, eval 5, ADR 013, decision 14). Each developer
-- posting's print also keeps where it is and the places it names for itself
-- (modules/catalog/domain/dedup/place-ties.ts): `places`, one bare name per place its key holds (at
-- most 16), and `named_places`, those plus the towns its location text lists and the places a
-- sentence of its text gives as alternatives ("based in Sioux Falls, SD; Sioux Center, IA; or
-- Omaha, NE"), at most 64. Two postings of one company and title in different places are weighed as
-- one place when one of them names both.
--
-- The requisition formats changed too ("Job ID: TW9319", "(#21013-18-1)"), and the formats are
-- part of the stored print (ADR 013): every stored print is cleared, so each posting counts as not
-- judged by the pair rule until its board is fetched again (pnpm attach-backlog queues those
-- fetches). A posting with no print keeps its job meanwhile: "can't tell", never "different".
update postings
set dedup_key = null, text_sketch = null, requisitions = null
where dedup_key is not null;

alter table postings
  add column places text[],
  add column named_places text[],
  drop constraint postings_print_whole_check,
  add constraint postings_print_whole_check check (
    (dedup_key is null) = (text_sketch is null) and (dedup_key is null) = (requisitions is null)
    and (dedup_key is null) = (places is null) and (dedup_key is null) = (named_places is null)),
  add constraint postings_places_size_check check (cardinality(places) <= 16),
  add constraint postings_named_places_size_check check (cardinality(named_places) <= 64);

-- How the attach step finds a posting's candidates now: the open postings of its company and title
-- in any place (the dedup key without its place part; neither part holds a "|"). This index
-- answers the same-key lookup too, so the key's own index goes.
drop index postings_dedup_key_open_idx;
create index postings_opening_title_open_idx
  on postings ((split_part(dedup_key, '|', 1) || '|' || split_part(dedup_key, '|', 2)))
  where closed_at is null and job_id is not null;
