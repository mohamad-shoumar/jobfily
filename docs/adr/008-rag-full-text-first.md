# ADR 008: Retrieval uses Postgres full-text search first

**Status:** accepted, 2026-11-29

**Context:** picking CV bullets and matching the answer bank don't need retrieval: both fit in the prompt (about 30 bullets, 30-50 answers). Retrieval is needed where there is too much to read.

**Decision:** Prepare's "why this company" answers (written by the user's assistant, ADR 010) look up passages in the company's own open postings with Postgres full-text search. Embeddings (hybrid search) are added only if the labelled retrieval eval shows they beat full-text search by at least 10 points.

**Consequences:** no vector store to run until it earns its place. The full-text lookup took 0.3-185 ms locally and runs in the worker, so no index is needed yet.
