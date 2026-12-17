---
audience: sites
kind: feature
---

The framed embed: `paidia site --embed-page` writes a page, `embed/`, that another site frames
with `embedFrame()` of `@paidia/core/embed-frame` (or `cdn/embed-frame.js`), for a page that runs
no element. Its code is foreign: the framing page's `run()` waits for the reader's press.
`paidia headers --embed-ancestors <origins>` says who may frame it. See `docs/framed-embed.md`.
