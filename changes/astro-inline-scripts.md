---
audience: sites
kind: breaking
---

The Astro integration no longer adds the hash of Solid's hydration script by itself. A site with `security.csp` names each inline script Astro does not hash, as its text or its `sha256-` hash, in `paidia({ inlineScripts })`; anything else is a `TypeError`. A text with a carriage return (the HTML parser makes it a line feed, so the hash would not match) or one that starts with a source of the policy (`'self'`, `nonce-…`, a `sha…-` hash other than a whole `sha256-` one, in any case) is refused too.
