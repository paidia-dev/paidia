---
audience: languages
kind: fix
---

`lib.npmOverrides` and `lib.npmWorkerOverrides` install `@paidia/core`, `@paidia/protocol` and `@paidia/worker` from their `npm pack` tarballs, which the install only unpacks: a language's `node_modules` builds again after `nix-store --optimise`, where it failed with "npm error Exit handler never called!". The files installed are the same, and the lock stays as it is. Their `env` is empty now.
