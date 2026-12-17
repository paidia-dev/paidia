---
audience: sites
kind: feature
---

The model hooks of every framework package (`usePlaygroundState`, `playgroundState`,
`createPlaygroundState`, `playgroundSignal`) take any model, a `createModel()` model too, and type
the slice by that model's snapshot. Each package exports `Selectable`, the type they take, and
`SiteItemViewHandle`, what `itemView` returns, the core's type. `@paidia/svelte` now exports `defineElements` and the
elements' types, as the other packages do.
