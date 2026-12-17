---
audience: languages
kind: fix
---

A worker in the browser that does not say it started within 5 minutes fails its start: the next
variant is tried, and with none left the playground says why and starts again at the next press.
Before, it stayed starting for good. `remote.startMs` still applies to a remote alone.
