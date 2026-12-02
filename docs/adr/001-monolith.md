# ADR 001: One NestJS codebase, two processes

**Status:** accepted, 2026-11-29

**Context:** fast work (page requests, under 500 ms) and slow work (a daily fetch of about 9,000 job boards; Prepare runs of 1-2 minutes) live in one product. Node runs our code on one thread, so slow work inside the API would slow every page, and a deploy would cut it off halfway.

**Options:** everything in the API; one codebase started as an API and a worker; separate services.

**Decision:** one codebase, one repo, one deploy, started twice: `api` (HTTP) and `worker` (queue handlers). They share modules and database code.

**Consequences:** slow work can't slow pages; there are no network calls between our own parts; everything is tested in one place. Separate services pay off with large teams or very high traffic, and this project has neither.

**Revisit when:** there is a measured reason, such as one part needing to scale on its own, or a crash in one repeatedly taking down the other.
