---
audience: sites
kind: fix
---

The element classes of `@paidia/core/element` are typed as constructors of their interfaces (`new PaidiaPlayground()` is a `PaidiaPlaygroundElement`), so a subclass under a page's own tag name has the typed members; `ElementClass` names the type.
