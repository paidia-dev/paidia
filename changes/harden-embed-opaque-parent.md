---
audience: sites
kind: fix
---

The framed embed's page drops a call from a framing page with an opaque origin (a `data:` page, a sandboxed frame) with one warning, instead of throwing on every answer and event; such a page cannot use `embedFrame()`.
