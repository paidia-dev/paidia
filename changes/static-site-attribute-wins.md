---
audience: sites
kind: fix
---

In `renderStatic`'s HTML, a site's own attribute (`options.attributes`) wins over the content's of the same name.
