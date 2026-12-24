---
audience: sites
kind: breaking
---

`createPlayground()`, `createModel()` and `update()` throw a `TypeError` for an option there is none of (`readonly` for `readOnly`) and for a value that does not fit, and name the right ones. Before, the option was ignored. Correct or delete what the error names.
