---
audience: sites
kind: breaking
---

`act()` takes one object, `{ output, item, action, args, by }`. `run()`, `act()`, `activate()`, `reset()` and
`undoReset()` throw a `TypeError` for an option they do not take, for a value that does not fit (a string for `argv`,
which is a list; a number for `range`), and for a `by` that is another word than `"site"`; each was ignored or misread
before.
