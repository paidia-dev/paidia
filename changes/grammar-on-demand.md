---
audience: sites
kind: breaking
---

A package's grammar is fetched when something first highlights (the editor, a code item, `tokens()`, `highlight()`), not when its name is resolved: a page with `editor="none"` and build-coloured code fetches none. `highlighterOf(entry)` from `@paidia/core/highlight` returns a promise, and a catalogue entry's `grammar` is the grammar's scope name. See the migration table.
