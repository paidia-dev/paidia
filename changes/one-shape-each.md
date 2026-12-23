---
audience: sites
kind: breaking
---

`playground-change` has one detail, `{ changes, code, by }`, on the element as on the model: the element's had `value`. `onEvent()` of a playground takes one listener, of a `CustomEvent`. `shown(output)`, said by a view that shows an output, is `showing(output)`. An item view reads its translator as a control's view does, `ctx.translator()`. See `docs/migrating.md`.
