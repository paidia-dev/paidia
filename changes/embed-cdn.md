---
audience: sites
kind: feature
---
A page with no build adds one script from a CDN that mirrors npm, pinned by its hash (`@paidia/core/embed`; `defineFrom()` of `@paidia/core/loader` is the same loader): every module, the sandbox frame and the language's index are checked by hash. `configure({ frames })` chooses an inline sandbox frame or copied frame documents; `paidia headers --cdn` prints the policy lines and `paidia frames` copies the documents.
