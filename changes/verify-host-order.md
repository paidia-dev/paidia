---
audience: sites
kind: fix
---

`paidia verify` runs the rules of a site's `_headers` in its host's order: on Cloudflare Workers by their patterns, on Cloudflare Pages as they stand in the file, and it fails a file that is right in one of the two alone. On Netlify, which cannot take a header off a path, it fails a frame that keeps the site's `Cross-Origin-Embedder-Policy`. [Hosts](docs/hosts.md) has a table of what each host does.
