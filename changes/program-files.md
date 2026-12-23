---
audience: languages
kind: feature
---

A program can hand the reader a file: the item kind `application/vnd.playground.file+json`,
`{ name, base64 }`, shown as a name, a size and a Download button. In TypeScript,
`ctx.file(name, content)` sends one. The page saves it at the reader's press alone, under a cleaned
name; `paidia check` reports a name that a page would change.
