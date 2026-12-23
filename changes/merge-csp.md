---
audience: sites
kind: fix
---

`mergeCsp` of `@paidia/core/headers` reads a policy as a browser does. It took the last of two equal
directives, which could loosen a page's policy, and limited what the policy left open.
