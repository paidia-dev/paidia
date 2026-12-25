---
audience: operators
kind: fix
---

A session ends with 4507 `output` once it has used up 16 MiB of output, of which 1 MiB comes back each second. Output in bursts, with pauses between, could go on at more than 5 MiB a second.
