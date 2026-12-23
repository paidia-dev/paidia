---
audience: sites
kind: breaking
---

One name for each type of a playground, in every package: `PlaygroundModel` is what `createPlayground()` gives and an element holds (`@paidia/core` called it `Playground`), with `PlaygroundSnapshot`; `Model` is what `createModel()` gives and a control's press gets (`PlaygroundCore`), with `ModelSnapshot` (`CoreSnapshot`, `PlaygroundCoreSnapshot`). `Model` is a type and no longer a class. A playground's type has `use(feature)`, which it always answered. See `docs/migrating.md`.
