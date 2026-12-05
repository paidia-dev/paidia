---
audience: sites
kind: breaking
---

The loader (`embed.js`, `defineFrom()`) closes the ends of its hash chain: a lazy import of a
URL that no chunk table lists is refused unless it is on the page's own origin, every copy of
the loader on a page shares one set of checks, `defineFrom()` loads from the URL `chunks.json`
came from after redirects, and a `<link rel="modulepreload">` of a listed chunk without the
table's `integrity` stops the load. Never preload or import a chunk URL yourself
(`docs/hosts.md`). The build fails on a lazy import the loader cannot check.
