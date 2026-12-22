---
audience: sites
kind: fix
---

`paidia verify` fails a rule of `_headers` whose pattern the host does not take: a second `*` on Cloudflare; on Netlify a `:name` that does not start its segment, or one with a `*` in the same segment. It passed such a rule as if the host applied it.
