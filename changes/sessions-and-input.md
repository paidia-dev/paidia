---
audience: languages
kind: feature
---

An output may declare `session: true` and get `produce.session`, the context role `document`,
`reset { session? }` and `release { sessions? }`; a worker may ask the reader for input during a
run with `playground/input`, once the host names the feature `input` (`docs/protocol.md` §5.2).
`serve()` gives a run of a session the text of the role `document` as its `document`; its
`ctx.context` holds only `prelude`, `setup` and `tests` (`ContextFile`).
