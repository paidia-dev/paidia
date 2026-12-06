---
audience: sites
kind: breaking
---

`new Highlighter(grammars)` at build time needs `{ translate }`: the translator is a chunk of its own, and pages that read compiled grammars never fetch it. `highlight()` and `highlighterOf(entry)` are unchanged. See the migration table.
