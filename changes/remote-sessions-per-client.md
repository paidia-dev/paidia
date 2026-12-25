---
audience: operators
kind: breaking
---

`limits.sessionsPerClient` follows the machine by default: 8, or one less than the jails of the default size that run at once, where that is less. On 2 CPUs a reader has 3 sessions, so another finds a jail free. It is 2 at least, one for the language server and one that runs programs, so where 2 jails run at once one reader can take both.
