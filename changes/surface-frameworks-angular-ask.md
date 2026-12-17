---
audience: sites
kind: breaking
---

In `@paidia/angular`, the `(ask)` output emits the `CustomEvent` (read `event.detail`, call `event.preventDefault()` to answer through `input-live` yourself) where it emitted the detail alone.
