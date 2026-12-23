---
audience: sites
kind: breaking
---

`stop()`, `release()` and `focus()` of a playground return nothing, before and after its code loads, as their types say; a call before the code is in runs once it is.
