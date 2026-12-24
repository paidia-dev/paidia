---
audience: sites
kind: fix
---

After `dispose()` every call on a playground rejects with one `PlaygroundError` (`cancelled`), where some failed with a
`TypeError` of the framework's own. `seed()` tells the console which stored result it could not take, and why.
