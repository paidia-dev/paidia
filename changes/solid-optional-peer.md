---
audience: sites
kind: breaking
---

Solid is a framework like the others: nothing of the elements uses it, and `paidia` no longer
requires `solid-js` or `@solidjs/web`. They are optional peers (`>=2`) that only `paidia/solid`,
the wrapper, needs. `paidia/solid/playground.css` is gone: the element adopts its own sheet, and
`paidia/themes/<name>.css` gives a preset. See `docs/migrating.md`.
