---
audience: sites
kind: breaking
---

The `notes` option of `createPlayground()`, `createModel()` and `update()` takes `readonly Note[]` (`@paidia/core/data`), no longer any list, and `files` takes `readonly SiblingFile[]`. A list read from JSON goes through `readNotes(json)` or `checkNotes(value)` first.
