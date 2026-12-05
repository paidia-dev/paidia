---
audience: languages
kind: breaking
---

A package's workers start by role: the worker that serves `outputs` runs alone when a page only
runs code, so it must not lean on the `lsp` worker, and `paidia check` now fails one that does
(`outputs alone`). A file two workers list is downloaded once.
