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

9. **One opening listed in several places** (amended 2026-12-05, migration 0011). The second tune batch (258 pairs, 167 of them one title in two places) showed the rule missing 19 duplicates, 15 of them one opening listed once per place: the key holds the place, so the two postings were never compared unless they shared a requisition in a format the rule read. Decision 14 in `evals/LABELLING.md` says when two places are one opening: (a) the text names the places as alternatives, (b) the role is remote across a region and the place tags are copies, (c) both carry one requisition number. Two places with nothing tying them stay two openings, even with identical text. The rule now follows (a) and (c):

   - **Places tied by the posting's own words** (`domain/dedup/place-ties.ts`). Each print also keeps the posting's places (one bare name per place its key holds: "Sioux Falls, SD" is "sioux falls", "Remote - US" is "united states", a bare "Remote" is none) and the places it names for itself: its places, every town its location text lists, and the capitalised items of a short sentence (at most 300 characters) that says "or" (in lower case: "Portland, OR" is Oregon) and names one of its own places ("This position is based in Sioux Falls, SD; Sioux Center, IA; or Omaha, NE"). Two postings of one named company and one title are **weighed as one place** (`onePlace`) when their places differ and one of them names a place of each; then they are one opening when one is a copy of the other (0.98), on one board or two: no tune pair shows one opening in two places on two boards, and Filevine's two openings, tied by an "or" list, share 0.19 of their text. A list joined by "and" is where a company has offices ("working across London, Paris, Barcelona, Milan, Edinburgh and Madrid"), not a choice for this role, and does not tie. Postings that share a place are not tied: one place is the key's business, and a town's branches stay apart there. A word of three letters or fewer is a place only in capitals ("US" and "CAN", never "us" and "can").
   - **Two more requisition formats**, both from the tune postings: "Job ID: TW9319" (Twitch, Irvine and Seattle) and a bracketed "#" number of dash-joined parts in a description, "(#21013-18-1)" (Encora, whose two openings of one title carry "(#20788-7-86)" and "(#20788-7-64)"). A bare year after a label ("Job ID: 2026") is never a requisition, as in a title.
   - **Placement** (item 5): the conflict is now any posting of the job on the same board with the same title, in any place, that is not the newcomer's opening; in one place that is the old rule (not a copy). Without it a posting listing several places could join a job and then let in a posting of an untied place: LS3P's location list is one opening with its Raleigh posting, Jacksonville's posting is another (tune pair-361), and a list whose text a Jacksonville posting copied would have put Raleigh and Jacksonville on one job in some orders of arrival. Unit tests place LS3P's three postings in all six orders, with the real texts and with such a copy, and get the same two jobs.
   - **Candidates and lock.** Attach now reads, besides its own jobs and the requisitions, the open postings of the same company and title in any place: the dedup key without its place, through a new expression index (`postings_opening_title_open_idx`, which also answers the same-key lookup, so `postings_dedup_key_open_idx` is dropped). The rule still only joins postings of one company key, so the per-company lock (item 6) still covers it; the 12-transaction test now also runs Interstates' Sioux Center and Sioux Falls postings at once and expects one job.
   - **Re-judging.** The requisition formats are part of the stored print (item 3), so migration 0011 clears every print; each posting keeps its job ("can't tell") until its board is fetched again, and `pnpm attach-backlog` counts those postings as `unjudged` and queues the fetches (item 7). Going down clears them again.

   On tune (258 pairs): wrong merges 1 (0.4 per 100, unchanged: Kalshi's "Software Engineer, Growth"), missed duplicates 11 (4.3 per 100), from 19 (7.4). By kind of pair:

   | Kind of pair           | Pairs (one / two openings) | Wrong merges before / after | Missed before / after |
   | ---------------------- | -------------------------- | --------------------------- | --------------------- |
   | same title, same place | 15 (4 / 11)                | 0 / 0                       | 0 / 0                 |
   | same title, two places | 167 (25 / 142)             | 0 / 0                       | 15 / 7                |
   | similar title          | 50 (2 / 48)                | 0 / 0                       | 1 / 1                 |
   | two job sites          | 26 (12 / 14)               | 1 / 1                       | 3 / 3                 |

   A pair's kind comes from its two postings: two job sites when their ATSs differ, else by their cleaned titles and places (the parts of the dedup key).

   What guards the new path is the tie, not the threshold: 28 tune pairs of two openings with one title in two places are exact copies. Of the tune pairs it weighs as one place (7), six are one opening and one (Filevine, 0.186 shared) is two; none of two openings is both tied and a copy, so the path adds no wrong merge on tune. Across the 483 tune postings, 28 have a sentence that passes the filter (20 sentences): 15 give the role's places as a choice ("based in San Francisco, Seattle or New York City", "Location: London or Bristol"), 2 give one office or remote, and 3 are boilerplate: Filevine's work-location policy ("candidates in or near these metro areas (San Francisco, Salt Lake City, Chicago, or New York) are fully onsite"), which ties its postings, and a Zscaler pay-range note naming the US. The lowest tied pair of one opening is LS3P's "Architect - Healthcare", 0.982 shared, 0.002 above the copy threshold: a copy that names its own office in a sentence or two can fall under 0.98, which is a missed duplicate, the side with the looser target.

   **Rejected with it:**

   - Comparing a company's postings of one title across places on text alone: 28 tune pairs of two openings with one title in two places share all of their text (Vynyl's Seattle and Dallas, Trainline's London and Barcelona), and 44 share at least 0.98.
   - Region coverage, decision 14 (b) ("Remote, Latin America" over a São Paulo tag; "open to candidates based in the US and Europe" over a "North America" tag; "We hire globally"). It needs a map of towns to countries and countries to regions the rule does not have, and remote wording alone is no tie: Caylent's Mexico and Brazil, Samsara's, Penn Interactive's and Affirm's US and Canada, and Power Digital's Mexico and Colombia are near-copies labelled two country hires. Four tune misses stay for this reason.
   - A country-level tie ("Location: US or Canada" over Atlanta and San Francisco): "authorized to work in the US or Canada" is common wording, and it would tie every pair of US cities of one title that says it.
   - A lower threshold for tied places, for LS3P's margin: one tune pair of two openings is tied (0.186), too few to place a second threshold.

10. **Remaining tune misses** (11), each with what the rule cannot see:

    - pair2-057 Didero: San Francisco and Toronto tags, while both texts say "a hybrid role based in NYC"; neither tag is named.
    - pair2-058 Linear ("Europe", "North America"), pair-346 Epic Games ("London", "Multiple Locations": "open to multiple locations across North America and Europe"), pair-420 bjak ("Indonesia", "Portugal": "We hire globally"), pair-320 Truelogic ("São Paulo", "LatAm", with "(Brazil)" and "(LATAM)" in the titles): a region covering a place, decision 14 (b), rejected above.
    - pair-369 Human Agency: "Location: US or Canada" over Atlanta and San Francisco, a country-level tie, rejected above.
    - pair-315 Nebius: "Germany" and "Tel Aviv"; the text names Berlin, not Germany.
    - pair-124 Socure: overlapping place lists on one board, 0.91 of the text shared, below a copy; MongoDB's two Paris openings share 0.94.
    - pair-330, pair-359 Spear AI on two job sites: "Bolling AFB" and "Bolling, AFB, DC", and "(SWE)" in one title only, so the keys differ.
    - pair-285 Kalshi: "(Kalshi Trading LLC)" and "(Affiliated Trading)" in the title.

**Rejected:**

- Keeping the key and tuning it: no title or place rule tells MongoDB's two Paris openings apart, or the two Flex companies together.
- Storing each posting's whole shingle set (exact similarity): 2 to 6 KB for the tune postings and unbounded for longer ones, instead of at most 2 KB, for a gain the 0.98 threshold does not need.
- A MinHash with one hash function per slot: the same size, but hundreds of hashes per shingle instead of one.
- A veto on two different requisition numbers (see 2).

**Consequences:**

- Eval 5 meets both targets on tune; the README's roadmap line stays open until the hidden split is run on a frozen commit.
- Known misses stay (item 10): a place covered by a region the text names, a tag the text does not name, overlapping place lists that are not copies, and a title reworded between boards (Kalshi's "Trading Systems Engineer").
- Order still matters in one case: while a job holds only a copy of an opening's ad on a second board, a different opening with the same key on the first board shares enough text across boards to join it. The pair rule itself calls that pair one opening; once the job holds a posting on that first board, the conflict check keeps the other opening out. Across places it does not arise, since tied places need a copy on any board (item 9).
- Two postings with no text never match by text.
- Each developer posting row grows by up to about 2 KB, plus its place names (at most 16 and 64; a median of 1 and 1, and at most 6 and 18, on the tune postings).
- A job merged across places takes its tags from its lead posting only, so a filter on countries sees the lead's place, not the other's. Requisition merges already had this.
