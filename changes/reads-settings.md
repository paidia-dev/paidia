---
audience: languages
kind: feature
---

A language server can check the code by what the reader chose, such as a dialect. The manifest says `readsSettings: true`, and the document that `serve()` gives to `diagnose` and the others has `settings`, the options and parameters of each output. The code is checked again when one changes ([docs/guide.md](docs/guide.md#the-editor-and-the-readers-choices)).
