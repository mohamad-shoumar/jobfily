# ADR 016: The profile: your field, the answers forms ask, and your CV as a PDF

**Status:** accepted, 2026-12-09. Extended 2026-12-11: the work history, the saved answers, reading the CV's text, and both over MCP.

**Context:** after the first sign-in, the web app asks a few questions once (the onboarding), so that later Prepare (ADR 010) can fill application forms without asking again: the field you work in, where you live, how to reach you, the countries you may work in and whether you need a visa there, how you like to work, pay, and the voluntary self-identification questions many forms ask. It also takes your CV. These are some of the most personal things Joblify will hold, so what is stored, how it is checked, and how it goes away must be settled before anything is built on it.

**Decision:** a `profile` module in the api (`apps/api/src/modules/profile/`), with three per-user tables (migrations 0014 and 0018, [data model](../data-model.md)) and the routes below, all behind the session and the Origin check like every other `/me` route. The saved answers are the `autofill` module's (`apps/api/src/modules/autofill/`, migration 0019), because forms are where they come from and go. The contracts are `profile.ts`, `work-history.ts`, `autofill.ts` and `questions.ts` in `packages/shared/src/`.

| Route                          | What it does                                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `GET /me/profile`              | the field, the answers, the CV's name, size and upload time, when the onboarding was finished, when last saved |
| `PATCH /me/profile`            | changes the parts it names (below); 400 naming each bad field                                                  |
| `PUT /me/resume`               | the PDF itself as the body (`Content-Type: application/pdf`), at most 5 MB; replaces any CV before             |
| `GET /me/resume`               | the PDF as uploaded, as an attachment, never cached; 404 when there is none                                    |
| `DELETE /me/resume`            | deletes the CV; 204 whether or not there was one                                                               |
| `GET /me/work-history`         | the jobs and schools, in the user's order, and when they were last saved                                       |
| `PUT /me/work-history`         | replaces both lists whole; 400 naming each bad field                                                           |
| `GET /me/answers`              | the answers saved for every job, by question                                                                   |
| `PUT /me/answers`              | saves one answer, or changes the one to the same question; 400 when it is about one company, or 300 are kept   |
| `DELETE /me/answers?question=` | deletes the answer to that question; 404 when there is none                                                    |

## Answers are optional and never guessed

- **Every answer is optional.** An answer never given is blank, and blank means Autofill (ADR 018) leaves that question on the form for you. Nothing is filled in by default: not your country from your IP, not "no" for a visa, not a pay figure.
- **Grouped, and a group is saved whole.** The answers are kept in groups (home, contact, citizenships, work countries, work, background, pay, voluntary, notes) in one `jsonb` column. A PATCH replaces each group it names whole and keeps the groups it leaves out, so the web app can save one step of the onboarding at a time, and an answer you cleared inside a group stays cleared instead of being merged back. Two saves at once each keep the other's groups: the row is held while one is written.
- **Checked on the way in and on the way out.** Every value is checked by the shared contract when saved (a country is two letters, a link is http or https, a choice is one of its list). What is read back goes through the same contract, group by group, so a group that no longer fits (a choice since removed from a list) reads as blank rather than breaking the page.
- **The field** is the broad field of work you are in, from a fixed list the database also checks (a test compares the two): software, sales and marketing, finance, healthcare, arts and media, law, education and social work. Only software is supported today; the others are kept so we know what people asked for. Picking one of the others, you may also ask to be emailed once when it opens (`notifyWhenFieldOpens`, migration 0016); changing the field takes that request back, and so does Stop on the Account page. Changing the field changes nothing else. (Migration 0015 replaced the first list, which named kinds of developer work such as AI/ML or data and picked the shortlist's starting roles; each of those became software.)
- **Home** is one line of street address, city, region, postal code, country and time zone, as forms ask them.
- **Finishing the onboarding** sets a date once. Finishing it again never moves that date.

## The work history

Many forms ask for every job and school again, one box at a time. The user keeps them once: for a job the company, title, place, start, end (or "I work here now") and what they did; for a school its name, degree, subject and dates.

- **Saved whole.** The order is part of what is saved, so a PUT replaces both lists. The web page warns when the lists were saved somewhere else (by the user's assistant, or in another tab) while there are unsaved changes; the last save wins.
- **Typed by the user, or written by their own assistant from their CV** and then checked by them on the profile page. Joblify's server never fills it in itself: reading jobs out of a CV's free text is guessing, and Joblify has no model of its own for personal data (ADR 012).
- **A date is a month**, and one not given stays blank.

## Saved answers

An answer the user agreed to keep is stored with its question and reused when another form asks the same one. Two askings are the same when `questionKey` says so: case, punctuation, the accents on Latin letters, characters nobody sees and a "required" mark do not matter; any other wording is another question, and so is another currency, `<`, `>` or `%`.

- **For every job, or for one job only.** An answer about one company must never fill another company's form. `isAboutCompany` decides by the question (it names the company, "us", "our" or this role, or asks for a cover letter) and by the answer (it names the company). Saving such an answer for every job is refused and the caller is told which and why; it can be kept with that job's card instead (`application_answers`), and goes when the card goes. The rule errs towards refusing: "Tell us about yourself" counts as about one company.
- **At most 300 for every job and 100 a job.** Past that, new questions are refused and saved ones can still be changed.
- Several answers are saved in one transaction that first locks the user's row (or the job's card), so two saves at once cannot pass the limit between them.

## Voluntary self-identification

Gender, pronouns, whether you are transgender, sexual orientation, ethnicity, Hispanic or Latino, disability, veteran status, neurodivergence, date of birth, marital status, religion, place of birth, other names and dependants are asked by some forms and are nobody's business otherwise.

- Each one is optional, and each choice question has "prefer not to say". The two are different: "prefer not to say" is an answer Autofill gives for you; blank leaves the question for you on the form, every time.
- They are kept only so that Autofill can answer those questions on forms. They are never used to rank or filter jobs.

## Deleted with the account

Every one of these tables references the user on delete cascade (data rule 1), so deleting the account deletes the answers, the work history and the CV with it; the account deletion test fills them before it deletes. Deleting the CV alone deletes its row: there is no copy elsewhere and no file on disk. The database's history (its point-in-time restore window, [deploy](../deploy.md)) still holds deleted rows until that window passes.

## The CV is kept as the uploaded PDF only

- The body is read by the route itself, counted as it arrives: over 5 MB is a 413 as soon as the count passes the limit (or at once when `Content-Length` says so), without keeping more than 5 MB in memory. The api's JSON parser never reads this content type, and no upload library was added.
- Only a PDF is kept: `Content-Type: application/pdf`, and the first bytes must be `%PDF-`; anything else is a 415. The name comes from `X-File-Name` (URI-encoded by the web app), cleaned to a base name of at most 200 characters ending in `.pdf`, with control characters, quotes and text-direction marks removed; none usable is `cv.pdf`. A SHA-256 of the bytes is stored with it.
- Downloading it sends `Content-Disposition: attachment` with the cleaned name, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`, so a browser saves it rather than showing it inside the app.

## The CV's text, read on request

`GetResumeText` gives the text of the stored PDF to the parts of the api that need it, so the user's own assistant can read their CV. There is no web route for it, and the text is never stored or logged. It answers `none` when there is no CV, and `unreadable` when the PDF is broken, needs a password, or runs into a limit below, and `scanned` when it holds pages with no text, so the user can be told what to do about each.

**The library is `unpdf` 2.2.3, pinned.** It is Mozilla's pdf.js (6.5.438) built for servers: one package of about 3 MB with no dependencies and no install script. `pdfjs-dist` holds the same parser, but unpacks to 38 MB and asks for a native canvas package, which reading text never needs. The text comes in the order the PDF draws it, which is the reading order on ordinary CVs; a test holds a one-column and a two-column one.

**A PDF is an attacker's file until proven otherwise**, so it is read in a process of its own (`infrastructure/pdf-text.child.ts`), not in the api's:

- Node's permission model allows that process to read its own code and the library's, and to start one thread. It has no network, no other file, no writing, and cannot start another process; once the library is loaded, the file and thread permissions are dropped too. Text is never run as code (`--disallow-code-generation-from-strings`), and it gets none of the api's environment, so it holds no database address or secret.
- **Memory: 200 MB**, counted on the whole process by a second thread that stops it. A worker thread in the api with a heap limit was measured and rejected: a PDF unpacks into buffers outside JavaScript's heap, which that limit does not count, and a 7 KB file grew past 1 GB. With the thread watching, the same files are stopped in about a second, and the container peaked at 194 MB of its 512.
- **Time: 6 seconds**, then the process is killed.
- **20 pages and 30,000 characters**; past either, the text is cut and says so (`truncated`).
- **One PDF at a time** for the whole api, the next ones waiting, so several large CVs at once cannot add up. A normal CV takes about half a second on half a CPU.

## Over MCP

The user's own assistant can read the CV's text and the work history (`profile:read`), replace the work history (`profile:write`), and read and save the answers kept for one job (`applications:read`, `applications:write`); the tools are in ADR 014. It never gets the profile's answers, the voluntary ones among them, or the answers saved for every job: they hold personal details it does not need, and Autofill fills them in without it. The CV itself holds the user's name and contact details, which the consent page says.

**Consequences:**

- The profile is the first per-user data that is personal in itself rather than about jobs. It stays in the user's own rows, behind `userScoped` (data rule 7), and another user asking gets their own empty profile, or 404 for a CV.
- Postgres holds the PDFs, up to 5 MB each. That is simple and goes away with the account; if CVs ever outgrow the database, moving them to object storage is a change to one repository.
- pdf.js is a parser for a format with a long list of security fixes: keep `unpdf` up to date. The separate process is the second fence, not a reason to wait: Node's own documentation says its permission model is no guarantee against code that is already running.
- Reading one CV at a time is enough for the server's size today. With many more users the reading moves to the worker, behind the same port (`PdfTextReader`).
