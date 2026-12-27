---
audience: sites
kind: breaking
---

`headersAt` moved from `@paidia/core/serve` to `@paidia/core/headers`, and `matches` is gone. `paidia verify` reads the pattern of a rule
in a site's `_headers` as Cloudflare and Netlify do: `*` anywhere stands for any characters, `:name` for one path segment, and a `:`
that no letter follows for itself. A pattern with many `*` no longer holds it for seconds.
