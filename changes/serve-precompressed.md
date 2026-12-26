---
audience: sites
kind: breaking
---

`paidia serve` and `serveDirectory` send the compressed files of a directory that was built with `--precompress`, as its `headers.json` says. The option `--precompressed` and `precompressed` of `serveDirectory` are gone: leave them out ([`docs/migrating.md`](docs/migrating.md)).
