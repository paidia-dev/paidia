---
audience: sites
kind: feature
---

A playground can have its language ready before the reader gets to it: `preload` (or `preload="files"`)
downloads it behind the page, `preload="engine"` also starts it and leaves it waiting (on a small device it
only downloads), for one playground or for all with `configure({ defaults: { preload } })`, and
`playground.preload("files" | "engine")` from a script. It is off by default, since every visitor pays for
it; `docs/sites.md` says what it costs.
