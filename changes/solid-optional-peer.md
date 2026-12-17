---
audience: sites
kind: breaking
---

Solid is a framework like the others: nothing of the elements uses it, and `@paidia/core` does
not require `solid-js` or `@solidjs/web`. Only `@paidia/solid`, the wrapper, has them as peers
(`>=2`). `@paidia/solid/playground.css` is gone: the element adopts its own sheet, and
`@paidia/core/themes/<name>.css` gives a preset. See `docs/migrating.md`.
