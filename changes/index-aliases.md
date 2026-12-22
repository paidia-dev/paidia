---
audience: sites
kind: fix
---

`paidia verify` fails an index that gives a package other aliases than its manifest, and `paidia site` no longer merges one: a page finds the package by the index's names, and `configure({ variants })` by the manifest's.
