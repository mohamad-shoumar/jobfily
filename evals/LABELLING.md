# How to label (Joblify evals)

You are the labeller. Read each posting and record what it **states**, never what you'd guess. These labels become the yardstick for the tagger, so a wrong label is worse than a missing one.

**Evidence must be copied exactly.** Every `evidence` string must be an exact substring of the posting's `title`, `locationText` or `descriptionText`: same case and punctuation, as short as still decides the tag (usually 2-15 words). `validate.ts` rejects anything else. A tag with value `not_stated` has evidence `null`.

## role (one of 14, or not_developer)

`software_engineer` (general, no specialty), `backend`, `frontend`, `full_stack`, `mobile`, `ai_engineer` (builds with LLMs and models in products), `ml_researcher` (research, training new models), `data` (data scientist, data engineer, analytics engineer), `devops_platform_sre`, `security` (security engineering), `qa_test`, `embedded` (firmware, hardware-near software), `solutions_fde` (solutions engineer, forward-deployed engineer, customer-facing building role), `engineering_manager` (manages engineers).

- `not_developer`: the job isn't writing software, e.g. Mobile Veterinarian, Sales Engineer (sells), Account Executive, mechanical, civil or electrical engineer, recruiter, IT support, product designer, product manager, data analyst who doesn't code.
- **Decide from the title first. Use the description only when the title is generic.** "Software Engineer" whose description says "you'll build our React frontend" is `frontend`. "Software Engineer, Backend" is `backend`.
- Evidence: the words that decided it, usually from the title.
- Never `not_stated` for role. If you truly can't tell, pick `software_engineer` and add a `note`.

## level (entry | mid | senior | staff_plus | not_stated)

Brackets have fixed edges: entry 0-1, mid 2-4, senior 5-7, staff_plus 8+ years.

Work through these steps in order.

1. **Look for level words in the title:**

   | Words                                                                                                                   | Level      |
   | ----------------------------------------------------------------------------------------------------------------------- | ---------- |
   | intern, co-op, trainee, apprentice, working student, graduate, new grad, entry level, junior, jr, associate, Engineer I | entry      |
   | mid, intermediate, medior, Engineer II/III                                                                              | mid        |
   | senior, sr, lead, tech lead, architect, Engineer IV+                                                                    | senior     |
   | staff, principal, distinguished, fellow, head of, director, VP                                                          | staff_plus |

   Decision 9 adds a few more. Manager, founding and forward deployed say nothing about level. "Senior Software Engineer I" is senior: the number is not a second level word.

2. **Look for an explicit ask in the description.** It counts like a title word (decision 7).
3. **Two or more different levels** ("Junior/Mid", or several levels in one posting): take the lowest (decision 8).
4. **Find the required years.** This is the `yearsMin` value (next section): preferred or softened years don't count. Turn it into its bracket: 3 → mid, 6 → senior.
5. **Decide:**
   - A level word and no required years → the word's level.
   - No level word but required years → the years' bracket. "Software Engineer" asking "5+ years" is senior, not `not_stated`.
   - No level word and no required years → `not_stated`.
   - A level word and required years in the same bracket → that level.
   - Years one bracket above the word → **the years win**. An "Intermediate" job asking 7+ years is senior.
   - Years below the word → **the word wins**. A "Senior" or "Tech Lead" job asking 2+ years is senior.
   - Years two or more brackets above the word → **the word wins**. A "Junior" job asking 5+ years is entry.
6. **Evidence:** the level word, or the years sentence when the years decided it.

## yearsMin (integer | not_stated)

The **required** minimum years of professional experience overall.

- "5+ years" → 5. "3-5 years" → 3. "at least two years" → 2.
- **Not requirements:**
  - preferred-only ("ideally 3 years", "nice to have", "bonus");
  - company history ("for the past 12 years we…");
  - benefits ("after 5 years of service");
  - age;
  - one skill's years when an overall figure exists. If the **only** figure is one skill's ("3+ years of Python"), use it.
- Evidence: the sentence part with the number.

## arrangement (remote | hybrid | onsite | not_stated)

- **remote:** the job is done from home (even "remote within the UK").
- **hybrid:** some office days.
- **onsite:** an office location and no remote or hybrid wording. Only if the posting says or clearly implies office work ("in our Berlin office", "on-site").
- **not_stated:** just a city, no other words.
- Evidence: the words ("Remote", "hybrid, 3 days in office", "onsite").

## countries (ISO alpha-2 list | ["*"] | not_stated)

Where the person may be. "London, UK" → ["GB"]. "Remote - EMEA" with no list → not_stated, plus a note. "Remote (anywhere)" / "work from anywhere" → ["*"]. "Remote - US" → ["US"]. Several cities → all their countries. Evidence: the location words.

## skills (list of {name, evidence})

Technologies, languages, frameworks, databases, clouds and tools the posting names as used or wanted ("Python", "Kubernetes", "PostgreSQL", "React", "AWS", "GraphQL", "Terraform", "LLMs").

- Use canonical lower-case names: `postgresql` (for Postgres/PostgreSQL), `javascript`, `typescript`, `node.js`, `react`, `react native`, `go` (Go/Golang), `c++`, `c#`, `.net`, `aws`, `gcp`, `azure`, `kubernetes`, `docker`, `ci/cd`, `llm`.
- **Not skills:** soft skills, methods ("agile", "TDD", "microservices" is OK as a skill), degrees, the company's own product names. Methods and protocols that are registry skills do count (decision 17).
- Include each skill once, with one quote.
- Don't infer: "Django" doesn't add "python" unless Python is written.

## note (optional)

Why the item is odd: "trap: Sales Engineer", "EMEA region, no countries listed", "title says Senior, asks 3 years".

## Output

Write a JSON array of `TaggerLabel` objects (schema: `apps/api/src/evals/labels.ts`).

- `id` = `${ats}:${board}:${externalId}`; `input` is the posting record exactly as given.
- **Save every 10 postings**, so nothing is lost if you stop.
- Then run the label validator (it checks every quote against the posting) and fix every line it reports.

## Decisions after the first pass (2026-12-01; 15-17 added 2026-12-03)

1. **Pre-sales solutions jobs** (Solutions Engineer/Architect, Sales Engineer, Customer Engineer):
   - `solutions_fde` only when the description says the person **builds or writes code**: integrations, prototypes for customers, production code, FDE work.
   - Mainly demos, discovery, RFPs or supporting a sales quota → `not_developer`, whatever the title says. Note "pre-sales".
2. **ML Engineer, Applied Scientist** (builds models into products) → `ai_engineer`. `ml_researcher` is only for research: papers, new training methods, research titles.
3. **Security:**
   - IT, network or tool-administration security with no software building → `not_developer`, noted.
   - A security _engineer_ who writes code, automation or detections → `security`.
4. **Years by degree** ("8 with a Bachelor's, 6 with a Master's") → use the **Bachelor's** figure, the most common path.
5. **Softened years:**
   - "typically", "usually", "likely have", "suggested", "ideally" → **not required** → `not_stated`.
   - Only plain asks count: "X+ years", "at least X", "minimum X", "you have X years".
6. **Years that aren't whole:** months → 0; "1.5 years" → 1.
7. **Level words in the description, not the title:**
   - An explicit ask ("We're looking for a Senior …", "As a Senior engineer you…", "Position level: Senior") counts like a title word.
   - A mention of senior colleagues does not.
8. **Several levels in one posting** ("Junior 0-5 / Senior 10+") → the lowest, as with two level words.
9. **More level words:** Externship → entry; Pleno → mid; Sênior → senior.
10. **Arrangement:**

- "remote or office, your choice" / "hybrid and remote options" → `remote` (the person may work remotely).
- In-person work with no office (clinic, shop, field) → `onsite`.

11. **Countries:**

- Bare "Remote" or a region with no country list ("EMEA") → `not_stated`.
- Only "anywhere", "worldwide" or "global" → ["*"].
- XK (Kosovo) is allowed.

12. **One opening per id:** a Workable job listed in several cities is ONE posting (the adapter merges them). Keep only the first copy.
13. **Approximate years** ("around 3+ years", "~8 years", "about 5 years") are a plain ask: use the number. Only softeners from decision 5 make years not required.
14. **Two places, one text.** Postings for two different cities or countries are **two openings**, even when the text is identical, unless the posting's own words make it one role open in several places:
    - (a) the text names those places as alternatives ("based in Sioux Falls, SD; Sioux Center, IA; or Omaha, NE");
    - (b) the role is remote across a region and the city tags are only copies (e.g. "Remote, Latin America");
    - (c) both copies carry the same requisition number.

    One city written two ways ("New York Office" / "New York, New York, United States"; "SF" / "San Francisco") is one place. A remote copy and an office copy of the same text with nothing tying them are **two** unless (a)-(c) applies. Same place and title but clearly different duties, team or contract type are still two openings.

15. **An office named only as a perk says nothing about the arrangement.** A nice office, free snacks, a parking spot, an on-site gym or catered lunches, listed as a benefit or a selling point: `arrangement` stays `not_stated`. Use `onsite` (or `hybrid`) only when the posting also says where or how the work is done ("This role is on-site", "based in our Berlin office", "in the office 3 days a week").
16. **"The ideal candidate has N+ years" is softened**, like "ideally" (decision 5): `yearsMin` is `not_stated`.
    - The same holds when those words head a list and the years sit in it ("Our ideal candidate:", "What makes you ideal:", "Ideally, you bring:"), and for a level word under them ("Ideal background: final-year student").
    - Level then follows the steps without those years: the title word, else an explicit ask (decision 7), else `not_stated`.
    - A plain ask elsewhere in the posting ("What we're looking for: 2+ years of ...") still counts.
    - So does a line that says it is required, even under such a heading ("Minimum of 3 years ...", "3+ years required").
17. **Skills: a registry skill the posting asks you to use counts, protocols and methods included.** The registry is `apps/api/src/modules/catalog/domain/skills/skills.json`; it has, for example, REST, GraphQL, gRPC, WebSockets, OAuth, JWT, TCP/IP, RAG, MCP, microservices, CI/CD, serverless, NLP and computer vision. This wins over "Not skills: methods" above; methods the registry doesn't have ("agile", "TDD") stay out.
    - List it when the duties or requirements ask for it (nice-to-haves too), with a quote that names it as whole words: "RESTful APIs", "serverless back ends", "a strong foundation in NLP".
    - Leave it out when it is only mentioned in passing: the company's description, product or history ("our platform runs 250+ microservices" in the About section), or a degree's field.
    - A tool whose name contains the word ("Serverless Framework") is that tool, not the method.
    - Names the registry doesn't have may be listed or left out: skills recall counts registry skills only.
