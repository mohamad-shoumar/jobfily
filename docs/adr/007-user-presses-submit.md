# ADR 007: The user submits every application; no extension in the first version

**Status:** accepted, 2026-11-28; updated 2026-12-03 (no Chrome extension). The part about the extension was replaced on 2026-12-11 by [ADR 018](018-extension-fills-the-user-submits.md): an extension fills the form. Jobfily still never submits and never gets past bot checks. Two more parts read differently today: an application is recorded as applied by "Mark applied" on the tracker, by an assistant's `move_application` tool, or by the extension once the job site thanked the user (there is no `mark_applied` tool); and the prepared answers with copy buttons come with Prepare ([ADR 010](010-prepare-agent.md)), which is not built.

**Context:** how do applications get sent? Some tools submit from their own servers through rotating addresses, retrying until the site's CAPTCHA passes. A Chrome extension that fills forms adds a second install after sign-up, which is a lot to ask before the product has proved itself.

**Decision:**

- Jobfily never submits an application and never gets past bot checks.
- There is no Jobfily browser extension in the first version.
- For each prepared job the web app shows every form question with its answer and a copy button, plus the tailored CV as a PDF. The user fills the form and presses Submit.
- Users who already have a browser agent (Claude in Chrome, ChatGPT Atlas) can let it fill the form from the prepared answers through our MCP server; they still press Submit.
- "Applied" is recorded by the user's "I applied" click or the MCP `mark_applied` tool.

**Consequences:**

- Getting past a bot check defeats a protection the employer chose, so we don't build it.
- Every application is one the user saw.
- Filling is slower without an extension; we revisit our own extension if users ask for it.
