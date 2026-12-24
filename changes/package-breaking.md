---
audience: languages
kind: breaking
---

`packageLanguage(from, out)` takes the place of `assemble(dir, source)` in `@paidia/core/build`.
`lib.mkLanguage` compiles the grammar by default (`compileGrammar = false` turns it off), and
`lib.mkLanguageNpm` needs a `name` ([docs/migrating.md](docs/migrating.md)).
