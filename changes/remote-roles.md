---
audience: sites
kind: feature
---

A remote takes `roles`: `configure({ remotes: { run: { url, roles: ["lsp"] } } })` runs a
package's language server on the remote while Run stays in the browser (`["outputs"]` is the
reverse). The reader's agreement still comes first: until they agree nothing they typed is sent and
the editor has no diagnostics. A remote that goes away moves only its own roles to the browser.
