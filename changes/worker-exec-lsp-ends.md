---
audience: operators
kind: fix
---

`paidia worker exec` exits 0 when its standard input ends (it exited 13), and `paidia worker lsp` answers a request that names a place outside its working directory with a JSON-RPC error for that request and goes on (it stopped the server).
