---
audience: sites
kind: breaking
---

The highlighter is `@paidia/core/highlight`, on Shiki's tokenizer primitives: the same tokens, 15 kB
less script. `Highlighter`, `highlighterOf`, `Grammar` and `escapeHtml` moved there from
`@paidia/core`, and `pg.tokens()` is empty until the highlighter has loaded; nothing on a page
that only shows code loads it.
