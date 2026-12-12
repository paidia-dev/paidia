---
audience: sites
kind: breaking
---

`paidia serve` and `serveDirectory()` read a header rule's path pattern as Cloudflare and Netlify
do, and as `paidia verify` does: `*` anywhere stands for any characters, `:name` for one path
segment. The rules `paidia site` writes mean what they meant. `headersAt` moved from
`paidia/serve` to `paidia/headers`, beside the new `patternMatches`, and `matches` is gone.
