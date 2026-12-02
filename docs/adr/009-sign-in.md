# ADR 009: Sign-in

**Status:** accepted, 2026-11-29; updated 2026-12-03 (no extension)

**Decision:** users sign in to the web app with Google or with email. The MCP server uses OAuth with the same accounts, so adding Jobfily to Claude or ChatGPT is one sign-in, and it works in claude.ai and ChatGPT, not only in local clients.

**Consequences:** the MCP server is a first-class way in (ADR 012), so its OAuth flow, token storage and per-user isolation are tested like the web app's (data rule 7).
