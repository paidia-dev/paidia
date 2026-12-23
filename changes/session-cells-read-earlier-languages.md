---
audience: languages
kind: feature
---

The language server's document for a cell of a session holds the earlier cells of the session, and
every run of such a cell, of an output that keeps a session or not, is sent the context `document`
without them. A worker that evaluates the open document for an output without a session must
evaluate the context `document` when there is one; `serve()` does.
