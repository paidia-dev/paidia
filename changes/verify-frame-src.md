---
audience: sites
kind: feature
---

`paidia verify` and the Astro integration warn about a page with playgrounds whose policies have no `frame-src`, `child-src` or `default-src`: nothing on it limits where a frame loads from. A finding has `warning: true` for it, and passes.
