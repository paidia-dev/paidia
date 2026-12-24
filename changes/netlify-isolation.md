---
audience: sites
kind: fix
---

On Netlify a site that sends `Cross-Origin-Embedder-Policy` or `Document-Isolation-Policy` to every path no longer puts them on the frames that run code: the rendered `_headers` sets the values that mean neither. A rule you added by hand for `/paidia/frame/*` can go.
