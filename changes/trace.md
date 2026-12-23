---
audience: languages
kind: feature
---

A program can send the steps of a run: the item kind `application/vnd.playground.trace+json`
(`docs/protocol.md` §5.3), a list of steps that each hold items, a title and the range of the code they
are about. The page shows it with a slider, Back and Next, and marks the range in the code; the static
page draws the first step and a list of the first hundred, and the copies as text list every step. `traceItem(steps, more?)` of `@paidia/worker` sends one,
and `@paidia/protocol` exports `TRACE_KIND`, `MAX_TRACE_STEPS`, `MAX_STEP_ITEMS`,
`MAX_STEP_TITLE_LENGTH` and `MAX_TRACE_LENGTH`. List the kind in the output's `kinds`, with `text/plain`.
