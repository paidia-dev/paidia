---
audience: sites
kind: fix
---

A new `storageKey` given to `update()` saves the reader's pending edits under the old key, then reads the new one; they went to the new key before. `dispose()` saves what the reader typed last, also an edit the editor had not yet reported.
