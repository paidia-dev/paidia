---
audience: languages
kind: feature
---

A worker on `serve()` that names the feature `files` reads the files beside the code as `ctx.files` (each `name`, a relative path, and `text`) and the hidden text after the code as `ctx.after`; before, `serve()` dropped both.
