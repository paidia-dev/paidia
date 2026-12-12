---
audience: operators
kind: breaking
---

The remote refuses a limits file (`--limits-file`, or the NixOS option `limits`) that holds a key
it does not know or a number out of its range, and names the file and the key: before, such a key
was ignored and the limit kept its default. `serveEngines({ limits })` checks the same. Correct or
delete what the error names. `monitorMs` now defaults to 250 and takes 10 to 250 (it was 5000),
`pingMs` takes 1000 or more, and a jail's `memoryMiB` at most 2^33. A file that is not JSON is
refused with its name alone.
