---
audience: sites
kind: breaking
---

`paidia serve` and `serveDirectory()` read a header rule's path pattern as Cloudflare and Netlify
do, and as `paidia verify` does: `*` anywhere stands for any characters, `:name` for one path
segment. The rules `paidia site` writes mean what they meant. `paidia verify` reads a `:` that no
letter follows as itself, as the hosts do, and a pattern with many `*` no longer holds it for
seconds. `headersAt` moved from `@paidia/core/serve` to `@paidia/core/headers`, beside the new
`patternMatches`, and `matches` is gone.
