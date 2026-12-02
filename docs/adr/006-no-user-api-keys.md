# ADR 006: No user API keys

**Status:** accepted, 2026-12-03 (replaces the earlier plan to send the user's own API key with each run)

**Context:** an earlier design had users paste their own Claude, OpenAI or DeepSeek API key, kept in the browser and sent with each Prepare run. Pay-per-use API pricing is expensive for a person preparing many applications, many developers already pay for a Claude or ChatGPT plan, and a key adds a setup step before the product does anything useful.

**Decision:** Jobfily never asks for an API key. Personal AI runs in the user's own Claude or ChatGPT through MCP (ADR 012); a small built-in quota on our own model may come later.

**Consequences:**

- No user secret is ever sent to, held by or logged by our servers.
- The server-side key handling (memory-only storage keyed by run id) is not needed.
- Users with no assistant plan get the shared catalog and shortlist, but no personal AI until the built-in quota exists.
