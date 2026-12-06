---
audience: sites
kind: feature
---

A page can enforce Trusted Types with the framework on it: `paidia headers --trusted-types` prints `require-trusted-types-for 'script'` and `trusted-types paidia paidia-loader` (alone, or with `--cdn`). The kernel's one HTML sink makes the `paidia` policy and the loader the `paidia-loader` policy; neither is a default policy, and a page that does not enforce Trusted Types is unaffected. An inline frame cannot start its workers under the page's enforcement: serve the frame documents (`paidia frames`).
