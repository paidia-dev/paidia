---
audience: languages
kind: fix
---

An error that `diagnose` of `serve()` throws was lost. It goes to the console, and the reader sees one diagnostic that
says the checker failed; the conformance kit fails on it. A list of diagnostics that does not fit the protocol is such
an error. A diagnostic's `code` and `source` may be of any length, in an item too. `ctx.input` reads a long input in
linear time.
