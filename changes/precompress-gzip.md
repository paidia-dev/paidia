---
audience: sites
kind: feature
---

`paidia site --precompress` writes a `.gz` beside each `.br`, and the nginx rules send it with
`gzip_static`, which a plain nginx has. A worker's `.mjs` file is stored as `.js`, so every server sends
it as a script and compresses it.
