# ADR 007: The extension fills the form; the user presses Submit

**Status:** accepted, 2026-11-28

**Context:** how do applications get sent? Some tools submit from their own servers through rotating addresses, retrying until the site's CAPTCHA passes.

**Decision:**

- Answers are prepared on the server.
- The Chrome extension fills the form in the user's own tab.
- The user presses Submit.
- There is no server-side submission and no getting past bot checks.
- Applications use the user's real email.

**Consequences:**

- Getting past a bot check defeats a protection the employer chose, so we don't build it.
- No job board offers outsiders an official submit API.
- Every application is one the user saw.
- "Applied" is recorded when the extension sees the submit succeed, when the user clicks "I applied", or through the MCP tool.
