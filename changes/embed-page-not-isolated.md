---
audience: sites
kind: fix
---

On a site that sends `Cross-Origin-Embedder-Policy` or `Document-Isolation-Policy` to every path, the framed embed's page runs code. Its rule now takes both headers off, as a frame's rule does: with them the page loaded no frame. Render the header file again (`paidia headers`), or build again with the Astro integration.
