---
audience: sites
kind: breaking
---

The Astro integration no longer adds the hash of Solid's hydration script by itself. A site with `security.csp` names each inline script Astro does not hash, as its text or its `sha256-` hash, in `paidia({ inlineScripts })`; anything else is a `TypeError`.
