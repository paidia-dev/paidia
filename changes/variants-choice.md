---
audience: sites
kind: feature
---

A site can leave out variants of a language: `configure({ variants: { ocaml: "single" } })`, or for one playground the attribute `variant` or the option of `createPlayground()`, with `"auto"`, `"single"` (no threads), `"threads"` or a list of indices (`docs/sites.md`). It never makes a variant run whose requirements do not hold. `paidia verify` fails a package whose every variant needs threads where the host or the build gives none. A site's exhaustive `switch` over `Fallback` needs a case for the new kind `excluded`.
