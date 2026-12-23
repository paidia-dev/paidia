---
audience: languages
kind: feature
---

A worker that says nothing for 30 s over the check of a text is restarted without that text (D208). For the
page to know which text it is, publish the diagnostics of each version, an empty list too, and say that a
run begins (`docs/protocol.md` §4.4). `serve()` does both.
