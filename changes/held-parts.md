---
audience: sites
kind: fix
---

The place kept for an exercise's hints, for the input fields and for the files beside the code has the part `hints`, `input` or `files` from the
first paint, and not only once their script has loaded. A page that lays these out with `::part()` sees nothing move.
