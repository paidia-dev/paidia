---
audience: sites
kind: fix
---

`<Playground>` of `@paidia/astro` writes the element's script tag once for a page, before its first one, and none with the integration's `script: false`. It had written one each time, also beside a bundle that loads the elements, which then failed with `two-copies`.
