---
audience: operators
kind: fix
---

`paidia engines` refuses a package with a link that leads out of its directory, other than straight to a path of `/nix/store`. It copied the file into the engine, where every session of that engine could read it.
