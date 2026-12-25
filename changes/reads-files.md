---
audience: languages
kind: breaking
---

A package whose runs and language server read the files beside the code says `"readsFiles": true` in its `source.json`. An example with `files`, and the kit's option `documentContext`, need it. Without it, a page that gives the language files says in the console that it works on one file.
