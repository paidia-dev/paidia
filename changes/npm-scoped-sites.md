---
audience: sites
kind: breaking
---

The npm package `paidia` is now `@paidia/core`, and each framework has a package of its own: `@paidia/react`, `@paidia/preact`, `@paidia/vue`, `@paidia/svelte`, `@paidia/solid`, `@paidia/angular` and `@paidia/astro`, each with `@paidia/core` as a peer (`npm install @paidia/core @paidia/react`). Rename `paidia` and `paidia/core` to `@paidia/core`, `paidia/<x>` to `@paidia/core/<x>`, `paidia/<framework>` to `@paidia/<framework>` and `paidia/types/<framework>` to `@paidia/<framework>/types`; `/cdn/*` is gone (load `cdn/` by its URL), and each catalogue and theme preset is its own export. Lock each package as `file:.paidia-<name>`, and ignore `.paidia-*` where `.paidia` was ignored.
