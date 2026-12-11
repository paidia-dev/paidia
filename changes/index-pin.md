---
audience: sites
kind: breaking
---

A `base` on another origin needs a pin also beside `sources`: `configure({ sources, base })` throws
`integrity-required` unless the call has an `integrity` or the directory is a source with its own. A
pin set after the first playground looked for its package now applies to what is fetched next.
