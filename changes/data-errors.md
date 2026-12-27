---
audience: sites
kind: breaking
---

`@paidia/core/data` no longer exports `PlaygroundError`, `ERROR_CODES` and their types. Import the class
and its types from `@paidia/protocol`, which has no `ERROR_CODES`; `@paidia/core` still exports the class.
