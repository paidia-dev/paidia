---
audience: sites
kind: fix
---

The loader (`embed.js`, `defineFrom()`) refuses a module whose request the CDN redirects, before
it runs: its imports would load from beside the redirected copy, unchecked. `defineFrom()` takes
the table's `integrity` only as the build prints it, one `sha384-<base64>`.
