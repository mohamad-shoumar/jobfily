# ADR 009: Sign-in

**Status:** accepted, 2026-11-29

**Decision:** users sign in with Google or with email. The extension uses the web app's session: logged in on the site means logged in in the extension. The MCP server uses OAuth, so it works in claude.ai and ChatGPT, not only in local clients.

**Consequences:** no second login for the extension. OAuth is what the MCP spec and the major assistants expect.
