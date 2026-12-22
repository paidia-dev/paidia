---
audience: sites
kind: fix
---

Code coloured by a build or on a server (the Markdown plugins, `Highlighter` of `@paidia/core/highlight`) is coloured to the end of every line. On a busy machine, a line that took over 500 ms had its rest in one colour, and lines after it could be wrong too, so two builds of the same page could differ. To stop slow lines in a build, pass `tokenizeTimeLimit` (in ms) to `Highlighter`.
