# Question categories (eval 8)

`tune.json` is the tune split: questions of real application forms (from
`apps/extension/src/answers/__fixtures__/questions.jsonl`), each labelled by hand with the category it
asks (`packages/shared/src/question-categories.ts`) or `unknown`, with `subjects` (the right ones, any
spelling) for a category that names one. Items marked `unsure` are only reported. The check and
hidden splits are not in this repo; a maintainer makes them later.

```
pnpm eval categories            # replay the recorded replies and score
pnpm eval categories --record   # ask the Claude Code CLI for replies not recorded yet (--max-usd caps it)
```

Replies are in `replies/<categorizer version>.jsonl`, keyed by a hash of the model and the exact
prompt; the questions are asked in batches of 25 in the order of `tune.json`, as
`pnpm categorize-questions` asks them. A change to the prompt or to the category list is a new
version, so every reply has to be recorded again.

| Prompt | Right (sure items) | Wrong and confident | Right and confident | Cost of the 245 |
| ------ | ------------------ | ------------------- | ------------------- | --------------- |
| v1     | 97.9% (190/194)    | 0                   | 88.7%               | $0.016          |
