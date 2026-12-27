---
audience: languages
kind: breaking
---

`source.json` has a schema, `schemas/source.v1.json`, also in `@paidia/protocol`: name it as `$schema`
and an editor completes the keys. `lib.mkLanguage` and `paidia package` check the source before they read a file, and
a key they do not know is an error that names the one it was likely meant to be
([docs/migrating.md](docs/migrating.md)).
