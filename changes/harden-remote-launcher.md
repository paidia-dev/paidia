---
audience: sites
kind: fix
---

A page that ends a worker on a remote's protocol error now closes with 4002 (a code a browser allows) instead of 1002, 1003 or 1009, which a browser's `WebSocket` refuses. The worker's failure is reported at once.
