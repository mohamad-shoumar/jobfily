# ADR 018: An extension fills the form; the user submits

**Status:** accepted, 2026-12-11; replaces the "no extension" part of [ADR 007](007-user-presses-submit.md)

**Context:** applying means typing the same answers into form after form. ADR 007 started with copy buttons and no extension, to spare a second install, and said we would look again if users asked for one. Most of a form is asked everywhere (name, work history, right to work, the CV), the user has already told Jobfily the answers, and nothing but software in the user's own browser can put them in the form on the job site's page. What ADR 007 says about submitting does not change.

**Decision:** a Chrome extension, "Autofill". The user clicks Autofill on a job in the web app; the extension opens the job's application form in a new tab, fills what it knows by code from the user's profile, work history, saved answers and CV, and stops there. On a form with more pages the user presses Next, and each page is filled when it opens. It says what it filled and what is left. The user reads the form, finishes it and submits it. No AI model takes part: an answer comes from what the user saved, or the question is left for them.

## What it never does

- **It never submits.** Two things see to that (`apps/extension/src/form/safety.ts`, `src/page/hold.ts`, with their own tests):
  - Every click on a button ("Add another", a Yes/No button, the one that opens a list) goes through one function, which refuses a button whose words could mean "submit" in the languages seen on job sites. It refuses "Next" and "Continue" too: on some forms that button sends the application or makes an account, whatever the page says about its steps. It never focuses a field or sends Enter.
  - While it fills, the page's submit events and `form.submit()` called by its scripts are stopped. The hold ends with the fill, so the user's own click on Submit works.
- It never types a password, creates an account, or signs in to a job site. A form behind a sign-in is left to the user, and the run says so.
- It never answers or gets past a bot check. It stops and tells the user to pass it.
- It never ticks a consent or signs for the user, and never guesses: a question with no saved answer is listed as theirs.
- It never writes over a field that holds a value, or one the user touched. A Workable list of jobs or schools with an entry it did not add is left whole.
- It never fills a box that nobody can see, or one that asks to stay empty.
- It saves an answer the user typed on a form as they leave its field, and shows "Saved · Undo" for a few seconds: Undo puts back what was kept before. The answer is kept for this job; for every job too only when the rules that fill answers kept for all jobs would fill it at another company (`answers/saved.ts`), never "how did you hear about us" or an answer naming the company. When unsure, it stays with this job. It never saves a voluntary answer (gender, pronouns, orientation, ethnicity, disability, health, veteran status), a criminal record, age or birth date, a consent, a password, a code or an identity number (`page/savable.ts`).
- A notice period or a pay asked for, typed on a form, fills the profile's field only when it is empty and the answer reads as one clear value (`answers/terms.ts`); it never changes a filled one.

## What it may do in the browser, and why

| Permission                                                                                                            | Why                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                                                                                             | keep the connection to the account and the state of a fill                                                                                                                                                                                                                        |
| `scripting`                                                                                                           | put the form filler in an application page                                                                                                                                                                                                                                        |
| `notifications`                                                                                                       | say when a form is ready, or needs the user                                                                                                                                                                                                                                       |
| `alarms`                                                                                                              | end a fill that hangs; after the user pressed Submit, ask whether it went through when the page does not say                                                                                                                                                                      |
| The Jobfily address; `*.greenhouse.io`, `jobs.lever.co`, `jobs.eu.lever.co`, `jobs.ashbyhq.com`, `apply.workable.com` | the api, and the forms: every board in the catalog is on one of these four job sites                                                                                                                                                                                              |
| Any other https site: **optional**                                                                                    | some companies show the form on their own site. Off until the user clicks "Allow on other job sites" in the extension's options; Chrome then asks once, for all https sites, and the same page takes it back. A fill that needs it ends as `no_access` and says where to allow it |

Whatever it is allowed, it puts its script only in the tabs it opened after a click on Autofill, and there the plan and the CV go only to the job's own form, since the user can lead that tab anywhere. The service worker decides it from the page's address (`fill/place.ts`):

- On the four job sites: only a page of this job's posting, by the posting's id. The list of jobs a closed posting leads to is read for its notice and given nothing.
- On any other site: the page the tab opened first. After that, the page a click on a button of the form led to within a minute, on the same site.
- Any other page gets nothing, and the bar is not shown on it. While the run waits for a sign-in, a check, a form or the next page, the bar there offers "Continue filling", and only the user's click on it makes that page the form. On another posting of the four job sites it offers nothing.

It does not ask for `tabs` or `webNavigation`, which Chrome words as "Read your browsing history", and a test of the manifest keeps it so.

## What it reads and sends

The extension itself talks to Jobfily only. What it writes goes into the job site's page, and that page may send it on before the user submits: Ashby saves each answer as it changes, and the sites upload the CV as soon as it is attached. A form left unsent can therefore leave answers with the job site, as it would when typed by hand; the privacy page says so.

Six routes (`/autofill`, contracts in `packages/shared/src/autofill.ts`):

| Route                                     | What it is for                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /autofill/account`                   | whose account it is connected to: the email, for the account page's question below and the extension's own options page                                                                                                                                                                             |
| `GET /autofill/jobs/:jobId`               | the plan: the posting to apply to, the account's email, the profile's answers, the work history, the saved answers (for every job, and for this one), the CV's name and size                                                                                                                        |
| `GET /autofill/resume`                    | the CV as a PDF, to attach to the form                                                                                                                                                                                                                                                              |
| `PUT /autofill/jobs/:jobId/run`           | how the fill goes: its state, how many questions are filled, the questions left for the user, and the form's questions (never their answers). A fill's first report puts the job on the user's tracker if it is not there; a later one without its card is 404, and a job they hid is refused (409) |
| `POST /autofill/jobs/:jobId/answers`      | an answer the user typed, for this job and, when the extension says so, for every job (with the job and company it came from), and profile facts for empty fields. One about this company is refused for every job, and the answer says what was kept where and which profile facts were filled     |
| `POST /autofill/jobs/:jobId/answers/undo` | takes one back: what was kept before is put back, each only while it is still the answer saved, and the profile facts it filled are emptied while unchanged                                                                                                                                         |
| `POST /autofill/jobs/:jobId/applied`      | the site thanked the user for their application: the card moves to Applied, and never back from a later stage                                                                                                                                                                                       |

- The posting in the plan is the open one the job shows; a closed job says so before a tab is opened.
- A new "filling" after a run ended (filled, failed, or silent for 2 minutes) starts a new run with its own start. The form's questions are kept until a run gives them again.
- The web app reads how a fill goes from the api, like any card. After each report the api took, the extension says "look" to the Jobfily page that asked (a port, with nothing in it), so the page need not wait for its next question; without it, after Chrome stopped the extension or in another browser, the page asks every few seconds while a fill is at work.
- Questions and answers are never logged. A run's log line holds the user's and the job's id, the state and the counts.
- What the form's questions are can also be answered without a fill (`GetFormQuestions`): from the last run, else from the job site's own public address where it has one and its robots.txt allows it. That is Greenhouse and Workable; Lever has no such address, and Ashby's robots.txt disallows it. Those requests go through the catalog's HTTP client, at its pace and only to its list of hosts.

## How an answer is chosen

By code in `apps/extension/src/answers/`, for each question the form shows:

1. A consent, a signature, a riddle or a question that checks for a person is the user's. So is a password.
2. An answer kept for this job comes first; then the profile and the work history; then an answer kept for every job.
3. Every rule knows the words it may meet. A question with a word none of them knows, one that starts with a condition ("If yes, ..."), or one that two rules answer differently is left.
4. An answer kept for every job is used only for a question of a kind that is the same at every company: experience with a named tool, languages, education, general questions about themselves ("What are your hobbies?"), expected pay in a stated currency, and a start that has not passed. Any other wording is left, and so is one that points at the job, the company, a place, a requirement or a promise. How the user heard of the job is never taken from them: a referral is true of one job only.
5. A choice is made only when one of the form's options says the answer, and everything that option says is known to be so: "I need sponsorship, I have an H-1B" is not chosen for someone whose visa we do not know. A cover letter is written only from an answer kept for this job.
6. Voluntary questions (gender, ethnicity, disability and the like) are answered only from the voluntary answers the user gave.

The rules are checked on 1,372 questions of real forms, each with the answer a made-up applicant must get or "left".

Greenhouse, Lever, Ashby and Workable each have an adapter that knows their markup. Any other form goes to a general one, which reads labels and standard controls, needs enough signs that the page is an application form at all, and else says `no_form`.

## How a fill goes

| State         | Means                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `filling`     | it is at work                                                                                             |
| `filled`      | it did what it could; the rest is the user's, and so is Submit                                            |
| `needs_check` | the page wants to know the user is human                                                                  |
| `failed`      | with why: `job_closed`, `no_form`, `sign_in_needed`, `timed_out`, `no_access`, `tab_closed`, `unexpected` |

**Continue filling** in the form's tab goes on from where it stopped, after the user signed in, passed a check, opened the form or loaded it again. The next page of a form is filled by itself once the user has pressed Next. Autofill on a job whose form is still open goes on in that tab, and after a submit that is not settled yet it asks about that one first. A fill whose tab is led away from the form ends as `tab_closed`.

| Limit                                                                  | Value                                                                                                                                    |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| a page that says nothing                                               | 60 s, then `timed_out`; the web app and the assistants read a fill silent for 2 minutes, or waiting at a check for an hour, the same way |
| one field, one file                                                    | 15 s, 45 s; then it is left to the user                                                                                                  |
| looking at a page again for questions its answers revealed             | 5 times                                                                                                                                  |
| telling Jobfily again what it could not be told                        | after 30 s, for as long as the extension keeps the run                                                                                   |
| waiting for the site's thank-you page after the user's click on Submit | 30 s, then it asks                                                                                                                       |
| one connection's requests                                              | 120 a minute                                                                                                                             |

A job is marked applied on the user's own click on Submit followed by the site's thank-you page, both on the run's own form, or on their "Yes" when asked; never by the extension's guess. Another job applied to in the same tab says nothing about it.

## How it signs in

It is a public OAuth client of the server in [ADR 014](014-mcp-server-and-oauth.md), with the same consent page, tokens, rotation and Disconnect. It differs in two ways.

**The code never passes through a tab's address.** Chrome's own `launchWebAuthFlow` hangs when the user signs in by email link, because the link opens another tab. So the consent page opens in an ordinary tab, and hands its answer to the extension in a message, which Chrome delivers to our extension id only (the store copy's when the deploy names it and that copy is installed, else the fixed id of a copy built from source). The extension checks `state` and `iss` and trades the code with its PKCE verifier. If another program starts a connection in the extension's name, the code still goes to the extension, which did not ask for it and drops it.

**Its token is for its routes, and only its token is.** The server has two resources (RFC 8707):

| Resource                | Who           | Scopes                                                                                                                                                                                                 |
| ----------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<origin>/api/mcp`      | assistants    | `shortlist:read`, `shortlist:write`, `applications:read`, `applications:write`, `profile:read`, `profile:write`; all of them when a request names none                                                 |
| `<origin>/api/autofill` | the extension | `autofill`, which must be asked for, and is granted only to a request whose redirect URI is the extension's. Nothing is ever opened at that address, so no other program can receive a code sent to it |

A token works at the resource it was issued for and nowhere else, so an assistant can never read the profile's answers or the CV through these routes, whatever it asks for, and the extension's token is refused by the MCP server. The rule is one function with its table of cases (`modules/mcp/domain/access.ts`).

`ExtensionGuard` lets a request in when, in this order: its `Origin` is the extension's (a copy built from source, with the fixed id, or the Chrome Web Store copy, whose id the deploy sets in `VITE_EXTENSION_STORE_ID`), or there is none (Chrome sends none with the extension's GETs), never a web page's, the app's own included; its bearer token is live and for this resource; its connection is under 120 requests a minute (counted with ADR 014's); and it has the scope. The session cookie is never read, so being signed in to the web app is worth nothing here. The api sends no CORS headers, so no page can read an answer.

In the browser, the tokens are kept in `chrome.storage.local`, closed to the scripts that run in pages, and requests are sent without cookies. The state of each fill (the job, the counts, the form's questions, and answers the page left as it went away, until the worker saves them) is in `chrome.storage.session`: in memory, gone when the browser closes, and forgotten when the form's tab is closed and nothing is left to ask, or when the extension is disconnected or connected to another account. The plan and the CV are never stored.

Only Jobfily's own pages may message the extension (`externally_connectable`), so no other site can ask whether it is there or start a fill.

**The web app and the extension may be signed in to different accounts**, on a shared computer or after a sign-out. So a page says whose it is (the email) when it asks for a fill, and the extension compares that with the account in the plan before it opens or reports anything: for another account it answers `not_connected`, and the page offers Connect. The page hears yes or no, never the other account's email, and job sites get neither. The same request finds out that the user disconnected the extension in Jobfily: on a 401 it asks for a new token once, and the refusal makes it forget the connection.

## Rejected

- **`shortlist:read` or another assistant's scope for the extension.** Every assistant could then call its routes.
- **A scope alone, with one resource.** One forgotten check would let a token cross over; with two resources the token itself says where it belongs.
- **The web app's session cookie for the extension.** Its requests would look like the user's own clicks to every route, and any script that could make the browser send one would have the same power.
- **Filling from the server** in a browser of our own: it needs the user's sign-ins, looks like a bot because it is one, and takes the form out of the user's sight.
- **A model that reads the form and answers it.** Slower, costs money for each form, and could write something untrue. An answer that needs writing is the work of the user's own assistant (ADR 006): once it is saved for the job, the extension fills it like any other.
- **Firefox and Safari** for now: one browser first.

**Consequences:**

- One more install for those who want it. Everything else works without the extension.
- Each job site's form is read by code written for it, so a site that changes its form breaks that part until it is fixed. The run then says what was left, and the user fills it by hand.
- The profile's personal answers, voluntary ones included, leave the server for the user's browser, over the connection they approved, and go into the form in front of them.
- Removing the extension does not end its connection: Chrome tells no one in time. The user disconnects it, or it ends after 30 days unused.

**Measured by:** `modules/autofill/interface/autofill-routes.int.spec.ts` (every route with no token, an assistant's, the session cookie alone, another user's, a revoked one, and from a web page; nothing private in the log), `modules/mcp/domain/access.spec.ts`, the extension's unit tests on saved copies of real forms, and `e2e/tests/extension/` (the built extension in Chromium; `never-submits.spec.ts` runs it over traps and over every saved real form).
