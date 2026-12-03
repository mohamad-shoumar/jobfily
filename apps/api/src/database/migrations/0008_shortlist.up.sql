-- What the shortlist reads (ADR 005, data rule 8, docs/data-model.md).

-- A job's title words, computed by the database from its title, so every job has them, old or new,
-- and no code path can forget them. The same three steps as titleWords() in
-- modules/shortlist/domain/title-words.ts, which a test compares on every real tune title:
-- ASCII letters lower-cased (any other letter is a separator, so no locale's case rules apply),
-- "back end" / "front-end" / "full stack" joined into one word, then a split on anything but
-- a-z, 0-9, + and #. The shortlist ranks by the rarer of the user's words a title holds
-- (title_word_weights).
alter table jobs drop column title_words;
alter table jobs add column title_words text[] not null generated always as (
  array_remove(
    regexp_split_to_array(
      regexp_replace(
        translate(title, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'),
        '(?<![a-z0-9+#])(back|front|full)[^a-z0-9+#]*(end|stack)(?![a-z0-9+#])', '\1\2', 'g'),
      '[^a-z0-9+#]+'),
    '')
) stored;

-- The date the board gives for each posting; null when it gives none. A job's posted_at is the
-- earliest of its postings' dates; the shortlist's "posted within N days" reads the newest listing
-- of the opening instead: the newest of its open postings' dates, a posting with no date counting
-- from the day the catalog first saw it (ADR 005).
alter table postings add column posted_at timestamptz;

-- A posting saved before this migration has no date of its own yet; its board's next change to it
-- writes one. When it is its job's only posting, the job's posted_at (the earliest date of its
-- postings) is that posting's own date, so it is copied now. Postings sharing a job keep none, and
-- count from first_seen, until their board changes them.
update postings p set posted_at = j.posted_at
from jobs j
where p.job_id = j.id
  and not exists (select 1 from postings q where q.job_id = p.job_id and q.id <> p.id);
