---
audience: operators
kind: fix
---

A remote no longer ends its process on a request it cannot read (`TRACE`, a `Host` or upgrade target that does not parse): it answers 400 or closes that socket. A worker entry in `remote.json` now names only `/nix/store/<hash>-<name>` closure paths, plain environment names and no NUL; a remote refuses an engine that does not at start.
