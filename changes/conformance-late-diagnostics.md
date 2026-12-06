---
audience: languages
kind: fix
---

The kit's session check of an erroneous document waits for the first diagnostics up to its patience, so a language server that answers late under load is no longer judged to have none.
