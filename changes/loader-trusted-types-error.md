---
audience: sites
kind: fix
---

A page whose `trusted-types` directive leaves out `paidia-loader` now gets an error from the loader that names the policy and `paidia headers --trusted-types`, instead of the browser's bare refusal.
