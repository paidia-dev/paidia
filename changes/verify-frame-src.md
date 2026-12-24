---
audience: sites
kind: breaking
---

`paidia verify` and the Astro integration fail a page with playgrounds whose policies do not limit where a frame loads from: no `frame-src`, `child-src` or `default-src`, or one that allows any host (`*`, `https:`, `https://*`). The finding names the page; `frame-src 'self'` passes. It is a warning (`warning: true`) for a page with no policy at all, and for nginx, Caddy and Apache, whose page headers `verify` does not read.
