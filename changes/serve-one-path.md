---
audience: sites
kind: fix
---

`paidia serve` and `serveDirectory()` no longer answer another spelling of a file's path (`//`,
`/./`, `%2f..%2f`): such a request matched no header rule, so a frame document went out without
its own policy. The paths a build writes and links to are answered as before.
