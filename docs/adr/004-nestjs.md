# ADR 004: The backend is NestJS and TypeScript

**Status:** accepted, 2026-11-29

**Context:** would a faster language, such as Rust, make responses faster?

**Evidence (estimated, then checked in the data-model benchmarks):** a shortlist request spends about 50-200 ms on the network and 5-30 ms in the database. Our own code takes about 1-5 ms in Node, or about 0.2-1 ms in Rust. Rust would save 1-3 ms out of a 100-300 ms page.

**Decision:** NestJS and TypeScript.

**Consequences:** our code is not where the time goes. LangGraph has a TypeScript version but no Rust one. NestJS is a widely used, well-understood backend stack.

**Revisit when:** a profile shows our own code is the slow part. Then rewrite only that piece.
