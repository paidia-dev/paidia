---
audience: operators
kind: breaking
---

`paidia-remote` has help, `--version` and one-line errors, and is on the path of a NixOS machine that runs a remote. It says what a remote does (`status`, `--json` for a program), turns `maintenance` on and off, and waits for the last session before a deploy (`drain`). These replace `paidia remote`. A signal lets the sessions finish for `stopSeconds`, and a second one ends them at once; no engine is left behind, nor what `paidia worker exec` started, also without a jail.
