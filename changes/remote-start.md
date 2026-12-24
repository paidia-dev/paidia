---
audience: operators
kind: feature
---

A remote opens its port last: after the settings, the engines and the limits it starts one jail, and where that fails it does not start and says why. The unit is `Type=notify`, so `systemctl start` waits for it. A link to an engine is followed; a directory without an engine, an engine whose command its jail would not have, and a control socket that another remote answers on stop the start. A session whose jail does not start has `error` in its line of the log.
