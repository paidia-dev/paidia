---
audience: sites
kind: feature
---

A site draws its own item kinds: `defineItemView({ kind, schema, view })` (from
`@paidia/core/element`, with the `schema` builders of `@paidia/core/items`) puts the view in the
output's light DOM. The framework checks and freezes each item first, and an item of foreign code
never reaches the view. Each wrapper's `itemView(Component)` and `controlView(Component)` draw a
component of your framework through the wrapper's own portal, so your contexts reach it.
`react-dom` is now a peer of `@paidia/react`. See "Extending" in `docs/elements.md`.
