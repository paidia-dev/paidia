---
audience: sites
kind: feature
---

A site's item view (`defineItemView`, and each wrapper's `itemView`) gets `ctx.output` and
`ctx.feature(name)`, as a built-in view does: the frozen API of a feature the playground
installed, so a view of its own tags kind can call `ctx.feature("steps")?.inspect(ctx.output, item.id, tag)`.
