---
audience: sites
kind: breaking
---

A site's feature is told the kind of a start, `"reader"`, `"host"` or `"auto"`, and no longer the reader's event or autorun's token: `host.run.beforeRun(hook)` calls `hook(kind)`, and `host.hold`'s question has `kind` and `check`, no `by`. The detail of `playground-change` that a feature hears is frozen; the element's event gives the page a copy.
