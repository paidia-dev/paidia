---
audience: sites
kind: breaking
---

`share` is yes or no, and the element's `id` names the playground in its link and in the key its edits are kept under: `id="x" share` for `share="x"` ([migrating](docs/migrating.md)). A page's only playground needs no `id`. `storage-key` is only for a site that has to keep the keys it has, and `createPlayground({ storage })` keeps the reader's edits without one.
