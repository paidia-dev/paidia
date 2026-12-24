---
audience: sites
kind: fix
---

A flake that imports `flakeModules.default` can name one of its own packages in `paidia.languages`
(`paidia.languages.tally.package = config.packages.tally`): that was an infinite recursion. With every
language switched off, building the directory is an error that says so.
