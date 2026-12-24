---
audience: sites
kind: fix
---

`value = null` or `undefined` on a `<paidia-playground>` always brings the page's own text back, and any other value
that is no string is a `TypeError`. The value reads back as a string, before and after the element has loaded.
