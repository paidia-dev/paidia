---
audience: sites
kind: fix
---

A marked line's label no longer takes a row of its own in the static view: it stands at the end of its line, as in the editor. The HTML has it as an empty `<span data-pg-label>` before the line feed, no longer as an attribute of the line's `<mark>`, `<ins>` or `<del>`.
