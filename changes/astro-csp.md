---
audience: sites
kind: feature
---

The Astro integration adds the sources that playgrounds need to Astro's own policy (`security.csp`), and the build's log says which. For `host: "none"` it also moves the policy's `<meta>`, as it is, to the start of the head, where it governs the whole page. `policiesFirst(site)` of `@paidia/core/build` does the same for any built site. A page that is not UTF-8 stays as it is, and the build names it.
