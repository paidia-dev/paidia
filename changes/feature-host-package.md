---
audience: sites
kind: feature
---

A feature's host gives the package once it is loaded: `host.package()` returns its manifest, a
copy of its directory's URL, the variant this browser runs and what the workers negotiated, so a
site's feature can read the package's examples or declared outputs as the built-in ones do.
