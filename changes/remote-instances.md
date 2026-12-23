---
audience: operators
kind: breaking
---

The NixOS module runs one unit for each of `services.paidia-remote.instances`, whole: its own engines, origins, address, secret and share of the memory. Before, another instance took all of these from the first.
