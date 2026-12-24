---
audience: languages
kind: fix
---

`paidia check` on a package without an `expected` file fails one check, which names the command that writes the file
(`--update <examples-dir>`), and runs the others. Its option `endless` passes a program so fast that it ends at the
bound on output, an end that now has an error code of its own (`ErrorCodes.OutputTooLong`, -32010).
