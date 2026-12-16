---
audience: languages
kind: breaking
---

`@paidia/protocol/schema` no longer prints JSON Schema: a schema has no `json()`, and `named` and
`document` are gone from it. `json(schema)` and `document(id, schema, defs)` of
`@paidia/protocol/schema-json` print a schema. A schema now carries `args`, what it was made from,
and `make(kind, check, ...args)` makes one of a kind of your own. See `docs/migrating.md`.
