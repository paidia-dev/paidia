---
audience: sites
kind: feature
---

A remote takes `roles`: `configure({ remotes: { run: { url, roles: ["lsp"] } } })` runs a
package's language server on the remote while Run stays in the browser (`["outputs"]` is the
reverse). The reader's agreement still comes first, and with only the language server on the remote it is
its own question ("Check code on host", "Not now"), while Run stays the plain Run: until they
agree nothing they typed is sent and the editor has no diagnostics. `roles` takes only `outputs`
and `lsp`. A remote that goes away moves only its own roles to the browser.
