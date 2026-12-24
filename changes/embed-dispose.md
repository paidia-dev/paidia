---
audience: sites
kind: breaking
---

The handle of `embedFrame()` has `dispose()`, which was `destroy()`, and an `EmbedError`'s `code` is one of a closed list, `EmbedErrorCode` (`docs/migrating.md`).
