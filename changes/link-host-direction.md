---
audience: sites
kind: fix
---

The host shown after a link in a language server's text is always drawn in its own order. A
right-to-left override in the words before it could draw it backwards, so that one host read as
another. The host is now in a `<bdi>` element, also in the `html` of `lsp.hover()`, and the override
(U+202E) is left out of the text. A tag's detail shows the host once.
