---
audience: languages
kind: feature
---

An output may declare `session: true` and get `produce.session`, the text that the session has not
run yet in `produce.textDocument.text`, `reset { session? }` and `release { sessions? }`; a worker may
ask the reader for input during a run with `playground/input`, once the host names the feature `input`
(`docs/protocol.md` §5.2). `serve()` gives a run of a session that text as `ctx.document`.
