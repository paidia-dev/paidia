---
audience: sites
kind: fix
---

`astro preview` serves the playgrounds with the headers that `host` will send, as `astro dev` does (Vite 6.1 and later); it had sent none. `astro dev` finds them on a site with a `base` too; it had answered 404. `frameAncestors` and `xFrameOptions` hold in both.
