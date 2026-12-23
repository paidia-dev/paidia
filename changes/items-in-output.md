---
audience: sites
kind: breaking
---

`<paidia-items>` is gone, and `PlaygroundItems` of each wrapper: `<paidia-output>` draws the items a
page gives it, set as its property `items` or `snapshot`, with a playground or with none. Its
attributes `language` and `base` say whose renderers draw bare items and where they are. See
docs/migrating.md for the `sed`.
