---
audience: operators
kind: breaking
---

`bubblewrap({ pids })` is gone: set `caps.pids` and `defaults.pids` in the limits instead. A `jails` whose jails at `caps.pids` and the supervisor's 64 tasks are more than the service's `TasksMax=` now stops the start, naming both (`docs/migrating.md`).
