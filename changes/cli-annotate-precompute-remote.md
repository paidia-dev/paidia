---
audience: sites
kind: feature
---

`paidia annotate` and `paidia precompute` take `--engines <dir>` and `--remote <url> [--secret-file <file>]`, as `paidia check` does: the notes and outputs of a language that runs only on a server are computed when the site builds. Both take `--timeout <ms>`, and `annotate` takes `--diagnostics-ms <ms>`. `annotateSite`, `precomputeSite` and `Precomputer` take `remote`.
