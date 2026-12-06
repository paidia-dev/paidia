---
audience: sites
kind: feature
---

`editor="plain"` is a rung between `none` and `basic`: a labelled text field of the browser's own, with no colours while typing and no language server, in a chunk of about 3 kB with no CodeMirror. Ctrl/⌘+Enter runs, Tab indents, Escape then Tab leaves the field, `readonly` is the field's own, and the field has the size of the static code. The attribute, `configure({ defaults })`, fences and `upgrade()` accept it.
