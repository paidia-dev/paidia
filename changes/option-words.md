---
audience: sites
kind: breaking
---

`paidia` names the words that an option takes when it is given another (`--host takes cloudflare, netlify, …, not iis`). Every
option that takes several values is repeated: `paidia pages --only notes --only outputs`, `--allow`, and
`paidia site --renderers` no longer read commas ([docs/cli.md](docs/cli.md)).
