---
audience: sites
kind: fix
---

`paidia site` refuses a package with a link that leads out of its directory, other than straight to a path of `/nix/store`. It copied the file, which then went online.
