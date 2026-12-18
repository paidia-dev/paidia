---
audience: sites
kind: fix
---

In a right-to-left language, a name or number filled into a text no longer trades places with its neighbours: every value is set between the invisible marks U+2068 and U+2069 (first strong isolate, pop directional isolate), and so is a value with a right-to-left letter or a directional control (such as U+202E) in a left-to-right text; each item of `t.list()` is isolated the same way. A site that compares such a text in a test expects the marks; `formatMessage()` takes the text's direction as a fourth argument, by default its locale's.
