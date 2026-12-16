---
audience: languages
kind: fix
---

`string({ pattern })` of `@paidia/protocol/schema` throws a `TypeError` where it is called for a
pattern with the `g` or `y` flag. A schema is frozen, so such a pattern made its first check throw.
