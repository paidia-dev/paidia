---
audience: operators
kind: breaking
---

The remote refuses a settings file with a key it does not know or a number out of its range, and names the file and the key: before, such a key was ignored and the limit kept its default. `serveEngines({ limits })` checks the same. A file that is not JSON is refused with its name alone.
