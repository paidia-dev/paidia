---
audience: sites
kind: fix
---

A package's manifest is frozen when it loads. The lists a playground hands out, such as its
`outputs` and its language's `aliases`, were the package's own: a script that changed one changed
it for every playground of that package. A write now throws a `TypeError`.
