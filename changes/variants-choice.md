---
audience: sites
kind: feature
---

A site can leave out variants of a language: `configure({ variants: { ocaml: "single" } })`, or `variant` of `createPlayground()`, with `"auto"`, `"single"` (no threads), `"threads"` or a list of indices (`docs/sites.md`). `paidia verify` fails a package whose every variant needs threads where the host or the build gives none. It never makes a variant run that would not run without it. A site's exhaustive `switch` over `Fallback` needs a case for the new kind `excluded`.
