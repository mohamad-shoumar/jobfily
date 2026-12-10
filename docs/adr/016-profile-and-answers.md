# ADR 016: The profile: your field, the answers forms ask, and your CV as a PDF

**Status:** accepted, 2026-12-09

**Context:** after the first sign-in, the web app asks a few questions once (the onboarding), so that later Prepare (ADR 010) can fill application forms without asking again: the field you work in, where you live, how to reach you, the countries you may work in and whether you need a visa there, how you like to work, pay, and the voluntary self-identification questions many forms ask. It also takes your CV. These are some of the most personal things Jobfily will hold, so what is stored, how it is checked, and how it goes away must be settled before anything is built on it.

**Decision:** a `profile` module in the api (`apps/api/src/modules/profile/`), with two per-user tables (migration 0014, [data model](../data-model.md)) and five routes, all behind the session and the Origin check like every other `/me` route. The contract is `packages/shared/src/profile.ts`.

| Route               | What it does                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET /me/profile`   | the field, the answers, the CV's name, size and upload time, when the onboarding was finished, when last saved |
| `PATCH /me/profile` | changes the parts it names (below); 400 naming each bad field                                                  |
| `PUT /me/resume`    | the PDF itself as the body (`Content-Type: application/pdf`), at most 5 MB; replaces any CV before             |
| `GET /me/resume`    | the PDF as uploaded, as an attachment, never cached; 404 when there is none                                    |
| `DELETE /me/resume` | deletes the CV; 204 whether or not there was one                                                               |

## Answers are optional and never guessed

- **Every answer is optional.** An answer never given is blank, and blank means Prepare leaves that question on the form for you. Nothing is filled in by default: not your country from your IP, not "no" for a visa, not a pay figure.
- **Grouped, and a group is saved whole.** The answers are kept in groups (home, contact, citizenships, work countries, work, background, pay, voluntary, notes) in one `jsonb` column. A PATCH replaces each group it names whole and keeps the groups it leaves out, so the web app can save one step of the onboarding at a time, and an answer you cleared inside a group stays cleared instead of being merged back. Two saves at once each keep the other's groups: the row is held while one is written.
- **Checked on the way in and on the way out.** Every value is checked by the shared contract when saved (a country is two letters, a link is http or https, a choice is one of its list). What is read back goes through the same contract, group by group, so a group that no longer fits (a choice since removed from a list) reads as blank rather than breaking the page.
- **The field** is the broad field of work you are in, from a fixed list the database also checks (a test compares the two): software, sales and marketing, finance, healthcare, arts and media, law, education and social work. Only software is supported today; the others are kept so we know what people asked for. Picking one of the others, you may also ask to be emailed once when it opens (`notifyWhenFieldOpens`, migration 0016); changing the field takes that request back, and so does Stop on the Account page. Changing the field changes nothing else. (Migration 0015 replaced the first list, which named kinds of developer work such as AI/ML or data and picked the shortlist's starting roles; each of those became software.)
- **Home** is one line of street address, city, region, postal code, country and time zone, as forms ask them.
- **Finishing the onboarding** sets a date once. Finishing it again never moves that date.

## Voluntary self-identification

Gender, pronouns, whether you are transgender, sexual orientation, ethnicity, Hispanic or Latino, disability, veteran status, neurodivergence, date of birth, marital status, religion, place of birth, other names and dependants are asked by some forms and are nobody's business otherwise.

- Each one is optional, and each choice question has "prefer not to say". The two are different: "prefer not to say" is an answer Prepare gives for you; blank leaves the question for you on the form, every time.
- They are kept only so that Prepare can answer those questions on forms. They are never used to rank or filter jobs.

## Deleted with the account

Both tables reference the user on delete cascade (data rule 1), so deleting the account deletes the answers and the CV with it; the account deletion test fills both before it deletes. Deleting the CV alone deletes its row: there is no copy elsewhere and no file on disk. The database's history (its point-in-time restore window, [deploy](../deploy.md)) still holds deleted rows until that window passes.

## The CV is kept as the uploaded PDF only

- The body is read by the route itself, counted as it arrives: over 5 MB is a 413 as soon as the count passes the limit (or at once when `Content-Length` says so), without keeping more than 5 MB in memory. The api's JSON parser never reads this content type, and no upload library was added.
- Only a PDF is kept: `Content-Type: application/pdf`, and the first bytes must be `%PDF-`; anything else is a 415. The name comes from `X-File-Name` (URI-encoded by the web app), cleaned to a base name of at most 200 characters ending in `.pdf`, with control characters, quotes and text-direction marks removed; none usable is `cv.pdf`. A SHA-256 of the bytes is stored with it.
- **No text is read from it yet.** Reading a PDF's text needs a PDF library, which is a dependency to choose with care (PDFs are a common way to attack a parser), so that is a later decision. Until then, the CV is a file you can download again, and the facts Prepare will cite are not stored.
- Downloading it sends `Content-Disposition: attachment` with the cleaned name, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`, so a browser saves it rather than showing it inside the app.

## Not over MCP yet

No MCP tool reads or changes the profile or the CV. The answers include personal details an assistant does not need to search jobs, and a scope for them should come with the first tool that has a reason to use them (Prepare).

**Consequences:**

- The profile is the first per-user data that is personal in itself rather than about jobs. It stays in the user's own rows, behind `userScoped` (data rule 7), and another user asking gets their own empty profile, or 404 for a CV.
- Postgres holds the PDFs, up to 5 MB each. That is simple and goes away with the account; if CVs ever outgrow the database, moving them to object storage is a change to one repository.
- When a PDF library is chosen, its reading runs on the stored bytes, and this ADR's "no text yet" changes with it.
