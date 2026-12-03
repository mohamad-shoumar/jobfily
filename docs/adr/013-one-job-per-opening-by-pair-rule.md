# ADR 013: One job per opening, decided by a pair rule on key, text and requisition

**Status:** accepted, 2026-12-03

**Context:** data rule 2 gives each opening one job. Until now a job was found by equality of its dedup key (company + cleaned title + place), backed by a unique index on open jobs' keys. On eval 5's tune split (108 labelled pairs) that key made 9 wrong merges and missed 7 duplicates, against targets of at most 1 and 5 per 100. The tune pairs show why:

- Six wrong merges are two openings with the same title and place on one board: their texts share 28% to 94% of their 5-word runs, while every one-board pair labelled one opening is an exact copy of the other (a re-post).
- Two wrong merges are two different companies that are both called Flex: their texts share nothing. One opening on two boards of one company (Kalshi's Greenhouse and Ashby boards) shares as little as a fifth of its text, since each board's ad is worded on its own.
- Two missed duplicates state one requisition number in both postings, though their titles or places differ: MetroStar's "(6842)" in two titles, DigitalOcean's "JR: 2026-8145" in a Denver and a Seattle posting.

A key alone cannot express any of these, and once two openings can share a key, a unique index on it is wrong.

**Decision:**

1. **The pair rule** (`domain/dedup/same-opening.ts`, `sameOpening`). Two postings are one opening when
   - they have one dedup key and a re-post's text: on one board at least 0.98 of their text shared (a copy); on two boards at least 0.1 (some of the same ad); or
   - one company states one requisition number in both, whatever their titles or places say.

   Text shared is the Jaccard similarity of the two texts' sets of 5-word runs ("shingles"), estimated from their sketches (below). The thresholds sit in the gaps the tune pairs show, as the sketches measure them, leaning toward fewer wrong merges, which hide a job and have the tighter target:

   | Threshold       | Highest pair of two openings below it            | Lowest pair of one opening above it       | Margins       |
   | --------------- | ------------------------------------------------ | ----------------------------------------- | ------------- |
   | one board, 0.98 | MongoDB, two "Senior Solutions Architect", 0.941 | three re-posts, 1.000                     | 0.039 / 0.020 |
   | two boards, 0.1 | two companies named Flex, 0.000                  | Kalshi "Site Reliability Engineer", 0.209 | 0.100 / 0.109 |

   Kalshi's two "Software Engineer, Growth" openings share 0.279 of their text across its two boards, as much as its true pairs do. Text cannot tell them apart; that one wrong merge is within eval 5's budget.

2. **Requisitions** (`domain/dedup/requisition.ts`): only the formats the tune postings use: "Req ID: …" and "JR: …" in a description, and a bracketed number of 4 to 12 digits, "(6842)", or "#3033" in a title. A year, "(2026)", is never a requisition: it would join a company's internships. A requisition counts only within one company (it is stored as "company|id"). Two different requisition numbers do not by themselves make two openings: a re-post may get a new number, and one company's "Req ID" in the tune split looks like a board's own posting id.

3. **A print per posting, stored** (migration 0006). The catalog keeps no posting text, and a fetch must not compare full texts against many jobs, so each developer posting keeps what the rule compares, set by the attach step: `postings.dedup_key`, `text_sketch` and `requisitions`.
   - The sketch is the 512 smallest distinct 32-bit FNV-1a hashes of the text's shingles (a bottom-k sketch), at most 2 KB a posting; the database refuses more. Two copies of one text have the same sketch; for other texts it estimates the similarity within about 0.01 at 0.95. The text read is capped at 120,000 characters, and making a print takes one pass over it.
   - At most 5 requisitions, each "company|id".
   - The three are set together or not at all (a CHECK).

   The hash, the shingle length, the sketch size and the requisition formats are part of the stored data: changing any of them must clear the stored prints in a migration, so the catch-up below judges every posting again.

4. **The eval scores what attach runs.** `pnpm eval dedup` builds each posting's print with the same function attach uses and scores `sameOpening`'s yes or no on each pair (`evals/registry.ts`: the board slug stands in for the company, `ats/slug` names the board). The two metrics, their targets and "a throw or any answer but true or false is never right" are unchanged. On tune: 1 wrong merge and 5 missed duplicates in 108 pairs (0.9 and 4.6 per 100), from 9 and 7.

5. **Which job a posting joins** (`domain/jobs/place-postings.ts`). The rule is not transitive: A and B, and B and C, can each be one opening while A and C are not. A job is therefore judged by **all** its open postings, not by its lead alone:
   - A posting stays on its open job while another posting of the job is its opening, or has no print yet, and no posting of the job **conflicts** with it: one on the same board, with the same key, that is not a copy. Such a posting is another opening, so the job is that opening's. (Without this, MongoDB's second Paris opening would join the first one's job through the first one's copy on another board, which shares 0.94 of its text: enough across boards.)
   - Else it joins the open job that holds a posting of its opening with no conflict, sharing the most text, then the oldest.
   - Else, alone on its job, it keeps the job while its own stored key is unchanged: edited text is still the same posting; a new title or place is another opening.
   - Else its own closed job opens again, when its key is still that job's; else a new job.

   The postings of one attach are placed in id order, and again until none moves, so a second attach of the same postings moves nothing. The lead alone was rejected as the thing to compare with: which posting leads depends on how each was tagged, so the job a posting joins would change with the tagger.

   A posting with no print (attached before this rule) is "can't tell", never "different": the first board read after this change must not pull postings off jobs whose other boards have not been read yet.

6. **No unique index; one lock per company.** One key may hold two open jobs (MongoDB's two openings in Paris), so `jobs_dedup_key_open_key` is dropped. What keeps one opening to one job is the attach step's lock: posting rows first (by id), then one advisory lock per company key (the company part of the dedup key), in one sorted pass, then the jobs. The pair rule only joins postings of one company key (one key, or one company's requisition), so every transaction that could give one opening two jobs takes its turn on that company. A lock per key would not do: one requisition joins two keys. An integration test runs 12 transactions attaching DigitalOcean's Denver and Seattle postings at once and expects one job. Companies with the same name share a lock, which only makes them take turns.

7. **Jobs attached by the old rule are judged again.** A posting with no print is attached again by the next fetch of its board, even when unchanged, as postings with no job already were. `pnpm attach-backlog [--dry-run]` counts both kinds by board (`unjudged` for the ones on a job) and queues a fetch of each such board. A second run, once those fetches are done, finds nothing; attaching postings that are already judged writes nothing.

8. **Going down** below migration 0006 is refused while a key holds two open jobs, naming how many: merging or closing one is a decision, not a schema change.

**Rejected:**

- Keeping the key and tuning it: no title or place rule tells MongoDB's two Paris openings apart, or the two Flex companies together.
- Storing each posting's whole shingle set (exact similarity): 2 to 6 KB for the tune postings and unbounded for longer ones, instead of at most 2 KB, for a gain the 0.98 threshold does not need.
- A MinHash with one hash function per slot: the same size, but hundreds of hashes per shingle instead of one.
- A veto on two different requisition numbers (see 2).

**Consequences:**

- Eval 5 meets both targets on tune; the README's roadmap line stays open until the hidden split is run on a frozen commit.
- Known misses stay: one opening listed once per city (Interstates, Didero, Linear, Socure) and a title reworded between boards (Kalshi's "Trading Systems Engineer") have two keys and no requisition.
- Order still matters in one case: while a job holds only a copy of an opening's ad on a second board, a different opening with the same key on the first board shares enough text across boards to join it. The pair rule itself calls that pair one opening; once the job holds a posting on that first board, the conflict check keeps the other opening out.
- Two postings with no text never match by text.
- Each developer posting row grows by up to about 2 KB.
