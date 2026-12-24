---
audience: sites
kind: fix
---

`@paidia/core/element`, `./element/define`, `./loader` and `./embed` import under Node, so an app that
renders its pages on a server can import `defineItemView` and `configure` from them. Before, the import
threw `HTMLElement is not defined`.
