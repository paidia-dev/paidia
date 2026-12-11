---
audience: sites
kind: breaking
---

`tokens()` gives the same array until the code changes, so it is typed `readonly Token[]`: copy it
before you change it.
