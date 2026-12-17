---
audience: sites
kind: breaking
---

A page that loads the elements from a CDN (`embed.js`, `defineFrom()`) adds an import map for
`@paidia/core/` before its first module script; `paidia headers --importmap <url>` prints it and
its hash for `script-src`. The files come from the package's new `cdn/mapped/`, whose modules import
each other through that map, so whatever a CDN redirects, no byte runs that differs from the pinned
table. `defineFrom()` takes `cdn/mapped/` and the hash of its `chunks.json`; it refuses
`cdn/element/`, which is now for a page's own origin, and a page without the map.
