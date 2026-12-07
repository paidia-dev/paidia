---
audience: languages
kind: feature
---

A language whose toolchain is a program can run on a remote: `lib.mkLanguage`'s `remote` declares a worker that compiles and runs the code natively (`paidia worker exec`) or bridges a native language server (`paidia worker lsp`), and `templates/native` shows it. See `docs/guide.md` §7.
