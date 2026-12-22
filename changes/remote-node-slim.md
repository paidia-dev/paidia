---
audience: operators
kind: fix
---

The engines that `lib.mkRemoteEngines` builds hold Node without npm and Corepack (`nodejs-slim_24`), hosted and native ones: less that a program inside the jail can read, and a smaller closure. A native worker whose `command` names another Node lists it in its `closure`.
