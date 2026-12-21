# The Joblify extension

Fills application forms in the user's own browser, from what they saved in Joblify. It never submits. What it may do, what it sends and why is [ADR 018](../../docs/adr/018-extension-fills-the-user-submits.md); how a user installs it is in the [main README](../../README.md#the-browser-extension).

```sh
pnpm --filter @jobfily/extension build      # into dist/, for JOBFILY_ORIGIN (http://localhost:5173 unless set)
pnpm --filter @jobfily/extension test:unit  # needs no browser, Docker or network
```

The build is one file per script, not minified, so what is loaded can be read. Its browser tests are in `e2e/tests/extension/` ([docs/testing.md](../../docs/testing.md#the-extension)).

## The Chrome Web Store build

```sh
JOBFILY_STORE=1 JOBFILY_ORIGIN=https://jobfily.example pnpm --filter @jobfily/extension build
```

It writes `dist-store/extension/` and the file to upload, `dist-store/joblify-extension-<version>.zip`, with `manifest.json` at the zip's root (it needs the `zip` program). It differs from the unpacked build in three ways:

- **No `key` in the manifest.** The key gives a copy built from source its fixed id (`EXTENSION_ID` in `packages/shared`); the store does not take a manifest with one, and gives the item an id of its own. That id goes in `VITE_EXTENSION_STORE_ID` ([docs/deploy-render.md](../../docs/deploy-render.md#chrome-web-store)): the web app tries it before `EXTENSION_ID`, and the api lets that copy in.
- **An https origin only,** never the localhost default: users install it for the real site.
- **No `JOBFILY_EXTRA_HOSTS`:** test hosts never reach users.

**The version.** Each upload must have a higher version than the one before, or the store refuses it. The version is `version` in `apps/extension/package.json` (one to four numbers up to 65535; the build checks). Before each new upload, raise it in a commit of its own: the last number for fixes (0.1.0 to 0.1.1), the middle one for a new job site or feature (0.1.1 to 0.2.0). A version never goes back, and a zip that was uploaded is never rebuilt under the same number with other code. The zip's name carries the version, so you can see which one the store has.

## Where things are

| In `src/`                    | What it does                                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background.ts`              | the service worker: hears the web app, the tabs it opened, alarms and notifications, and passes each to `fill/`                                                                               |
| `content.ts`                 | the script put in the form's page                                                                                                                                                             |
| `options.ts`, `options.html` | the options page: connect, disconnect, allow other job sites, and what a closed form left open                                                                                                |
| `manifest.ts`, `../build.ts` | the manifest for one Joblify address, and the build                                                                                                                                           |
| `connection.ts`, `api.ts`    | the sign-in and its tokens, and Joblify's `/autofill` routes                                                                                                                                  |
| `fill/`                      | one run, from the click to its end, in the service worker: its state (`run.ts`, pure), where that is kept (`runs.ts`, `stored.ts`), the messages to and from the page, the words shown for it |
| `form/`                      | one page: ask for the answers, fill, read back (`fill-page.ts`), and what may be pressed (`safety.ts`). `types.ts` is the contract between the parts                                          |
| `sites/`                     | one adapter per job site, and `general.ts` with `general/` for any other form: finds the questions and sets a value in a way that site accepts. Knows nothing about the user                  |
| `answers/`                   | decides the answer to a question from the user's saved data, or leaves it. Knows nothing about pages                                                                                          |
| `page/`                      | what the user sees in the form's tab: the bar, the marks on what is left, saving what they type as they leave each field (Saved · Undo), "Did it go through?"                                 |

The service worker can be stopped by Chrome at any moment, so it keeps nothing in memory that a run needs: that is in `chrome.storage.session`, and an alarm ends a run whose page has gone silent.

## Rules

- **Every click on a button goes through `press()`** (`form/safety.ts`), which refuses a button whose words could mean "submit" in any of the languages it knows, and one that says "Next" or "Continue": the page cannot be trusted to say that it does not send. On a form with more pages the user presses Next, and the page that opens is filled. No `button.click()` anywhere else. The linter refuses a new direct click; the files that click a radio, a checkbox or an option are named in `eslint.config.js`. Radios, checkboxes and the options of a list are set directly; never by focusing a field or sending Enter, which can submit a form.
- **A run belongs to its job's form, not to its tab** (`fill/place.ts`): the plan, the CV, the bar and "applied" are for a page that is the form, and every message that needs one of them asks.
- **Submits are held while a form is filled**: the page's own submit events, and `form.submit()` called by its scripts. The user's own click on Submit works again as soon as the fill has ended.
- **Never a guess.** An answer is what the user saved, or the question is theirs. A question with a word the rules do not know, two rules that disagree, or a list with no option that says it, and nothing more than is known: left. Consents, signatures and "are you human" questions are always left.
- **Another wording of a saved answer** is filled only when the plan's `questionCategories` (the shared categories table) are confident that both questions are of one `reuse` category marked `sameAnswer`, with the same subject, one answer text younger than the category's expiry, under every lock of an answer kept for all jobs; a saved Yes or No never fills a box that asks for words (`answers/saved.ts`, `keptByCategory`).
- **What is in a field stays.** A field that holds a value, or that the user touched, is not written over.
- **Only what people can see.** A box that is see-through, off the page, cut away or squeezed flat is no question, and neither is one that asks to stay empty: sites set such traps for robots (`sites/general/visible.ts`).
- **Read back.** A field counts as filled only when the page shows the answer after it was set.

## Adding a job site

Any form that needs no account is already tried by the general filler once the user allows other job sites. A site gets an adapter of its own when the catalog reads its boards:

1. Add its boards to the catalog: `ATS` in `apps/api/src/modules/catalog/domain/taxonomy.ts` (its `CHECK` lists need a migration), a board reader, and the `ats` list of the plan in `packages/shared/src/autofill.ts`.
2. Save some of its real forms in `src/sites/__fixtures__/<site>/`, scripts taken out: short and long ones, one with a list of jobs or schools if it has them, a closed job and its "thank you" page. No real applicant's details.
3. Write the spec against them, then the adapter: a `Site` (`form/types.ts`) that finds the fields, sets and reads each kind, gives the Next button (only to tell the user of it) and knows the page after a submit.
4. Add it to `SITES` in `src/sites/index.ts`: its hosts, the adapter, the address where a job's form opens, and where its addresses hold the posting's id.
5. Add its hosts to `JOB_SITES` in `src/manifest.ts` and to `manifest.spec.ts`. Chrome switches the extension off on update until the user accepts a new site, so add only the hosts its forms are on.
6. Give it a place in `PLACES` in `e2e/tests/extension/real-forms.ts`, so the never-submits test covers every saved form of it.
7. Name it where the sites are named: the install dialog, the privacy page, the README and ADR 018.

A site that breaks: save the form that fails as a new fixture, make the spec fail on it, then fix the adapter.
