---
audience: operators
kind: feature
---

The host paths a jail may mount its closure from are yours to list: `mounts` of the NixOS module and of `serveEngines()`, `--mount <path>` of `paidia-remote` and of `paidia serve`, `/nix/store` by default. An engine whose closure resolves elsewhere, or an entry that is not a plain absolute path or is a symlink, stops the start, naming it.
