---
audience: sites
kind: fix
---

`playground.css` and `static.css` are minified in the built directory and in `@paidia/core/static.css`: about a third smaller on the wire, same rules (esbuild minifies them). A site that diffed or patched the sheet text should read `@paidia/core/themes` or the source in the repository instead.
