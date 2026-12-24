---
audience: sites
kind: breaking
---

`@paidia/core/data` and `@paidia/data` no longer export the class `NotationError`: what `parseNotation` throws is told by
`error.name === "NotationError"`, whichever copy threw it ([docs/fences.md](docs/fences.md#notes)).
