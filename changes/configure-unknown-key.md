---
audience: sites
kind: breaking
---

`configure()` throws a `TypeError` for what it used to ignore: a key it does not know, at the top or
inside a remote, a source or a feature; an instance of a class in place of a plain object; an
`integrity` that is no Subresource Integrity value. `configure()` without an argument throws too. The `sandbox` option of `@paidia/astro` and
`@paidia/core/vite` throws for an unknown key too. Correct or delete what the error names.
