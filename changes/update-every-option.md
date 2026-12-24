---
audience: sites
kind: breaking
---

`update()` of a playground changes every option that can change, now also `setup`, `prelude`, `tests` and `dependsOn`. The setters of the model for these and for `live`, and `setKeymap()`, are gone: `playground.update({ prelude })`. `code` keeps its setter, and the elements keep their properties. The model keeps a copy of a list given as an option: a change of your own list counts when `update()` gets it.
