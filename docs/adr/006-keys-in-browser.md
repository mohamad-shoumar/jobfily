# ADR 006: The user's AI key stays in their browser

**Status:** accepted, 2026-11-29

**Context:** Prepare runs on the user's own AI key (Claude, OpenAI or DeepSeek). We don't want to store users' keys.

**Options:**

- A) the key stays in the browser and is sent with each Prepare run;
- B) the AI runs in the browser;
- C) we store the key encrypted.

**Decision:** A. The key is held only while that run is going (at most 1 hour) and deleted at the end. It is never logged and never written to a checkpoint. In the same browser there is nothing to re-enter; a new device or a logout means entering it again.

**Where the key sits during a run:** in the API process's memory only, keyed by run id. The worker fetches it over localhost. It is never in the queue row, a checkpoint or a table. If the API restarts mid-run, the user sends the key again.

**Consequences:**

- Our database never holds a long-lived secret.
- The agent, fact checks and traces stay on the server; option B would lose them.
- Nothing can run while the user is away.
- App pages must load no untrusted outside scripts, since a script on the page could read the key.
