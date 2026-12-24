---
audience: sites
kind: feature
---

`@paidia/core` ships `cdn/licenses.md` and `cdn/licenses.json`: each npm package the scripts of `cdn/element/` and `cdn/chunks/` bundle, with its licence text and the files that hold it, and the tarball's `REUSE.toml` names those files under their licences (D150). `dist/licenses.md` and `dist/licenses.json` do the same for the HTML parser in `dist/build/`. `checks.npm` fails if a bundled package is missing from them.
