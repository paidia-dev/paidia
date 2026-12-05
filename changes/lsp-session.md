---
audience: sites
kind: feature
---

The model keeps the document on the language server itself, and answers `complete`, `signatureHelp`, `definition`, `references`, `highlights`, `foldingRanges`, `codeActions`, `format`, `rename` and `diagnosticsSettled` with no editor; `capabilities` says which the server offers. `hover` and `inlayHints` keep their names. The editor is a client of the same session.
