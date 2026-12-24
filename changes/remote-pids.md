---
audience: operators
kind: feature
---

A jail's processes and threads are a limit of the settings file: `pids` in `caps`, `defaults` and `floors`, 8 to 2^22, default 128 and cap 512. An engine that states more than `caps.pids` is refused with 4507 `processes`; raise the cap to serve it (`docs/remote.md`, "Limits").
