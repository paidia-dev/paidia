---
audience: operators
kind: fix
---

A remote that starts takes away the `paidia-jail-*` and `paidia-args-*` folders that a killed remote of the same user left in the temporary directory, once it can prove that one gone (Linux).
