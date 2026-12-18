---
audience: sites
kind: fix
---

`lib.npmOverrides` and `lib.mkNodeModules` install each `@paidia/*` package from its `npm pack` tarball, which the install only unpacks: a site's `node_modules` builds again after `nix-store --optimise`, where it failed with "npm error Exit handler never called!". The files installed are the same, and the lock stays as it is. The `env` that `lib.npmOverrides` returns is empty now; a site that sets `npm_config_install_links` for the install can drop it.
