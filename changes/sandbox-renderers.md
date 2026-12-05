---
audience: sites
kind: feature
---

`configure({ sandbox: { renderers: "built-in" } })` stops a language package's renderer modules from running: their output shows its text alternative, and HTML output still draws. It closes the WebKit connection leak described in docs/sandbox.md.
