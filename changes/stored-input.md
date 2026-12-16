---
audience: sites
kind: fix
---

In a playground with `inputs`, the built-in stores (`storage="local"`, `"session"` and `"indexeddb"`) now give back the reader's standard input and options with the stored code, as a site's own adapter could; entries saved before load as they did.
