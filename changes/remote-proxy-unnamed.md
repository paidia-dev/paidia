---
audience: operators
kind: feature
---

The remote's log has a `warning` where `trustedProxies` misses the proxy in front: at the start, if `publicUrl` is `wss:` and the list is empty, and once when an address that is not in the list sends `X-Forwarded-For`. Without the list all readers behind the proxy count as one.
