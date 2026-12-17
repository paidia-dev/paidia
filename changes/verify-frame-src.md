---
audience: sites
kind: breaking
---

`paidia verify` and the Astro integration fail a page with playgrounds none of whose policies limits where a frame loads from: no `frame-src`, `child-src` or `default-src`, or one that allows any host (`*`, `https:`, `https://*`). The finding names the page; `frame-src 'self'` passes. For nginx and Caddy, whose page headers verify does not read, it is a warning (`warning: true`).
