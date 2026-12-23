---
audience: languages
kind: fix
---

`paidia exercises` and `lib.checkExercises` fail when no cell and no exercise ran: the package has no
browser variant (a native language), or each needs a feature this Node.js lacks, which the failure
names. Before, the check passed. A native package's own examples are checked through a remote:
`paidia check <package-dir> --remote <url>` against a running `paidia-remote` (`@paidia/remote`), or `--engines <dir>`, which starts one itself once `@paidia/remote` is installed. A package whose language server
alone is native has its cells and exercises run.
