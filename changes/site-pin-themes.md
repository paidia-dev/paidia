---
audience: sites
kind: feature
---

`paidia site` prints the hash by which a page on another origin pins the directory, and writes every theme preset into it, as
`element/themes/<name>.css`. A language's npm package has its `data-sources` line in the README. `paidia check --json` and
`paidia verify --json` print the findings as one JSON array ([docs/styling.md](docs/styling.md#theme-presets),
[docs/cli.md](docs/cli.md)).
