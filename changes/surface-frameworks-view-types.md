---
audience: sites
kind: feature
---

The view helpers of every wrapper default `ctx` to `SiteItemCtx` and a control view's props to `BoundControl` and `ControlViewContext`, so a component reads `ctx.translator()` with no type of its own. Vue's `itemView` and `controlView` infer their types from the component, and `@paidia/vue` exports `ElementSource`.
