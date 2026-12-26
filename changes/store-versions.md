---
audience: sites
kind: breaking
---

A `ProgramStorage` of your own gets the version it is to replace as the third argument of `save`, or `null` for a new program, and `load` rejects where it could not read. The server of `httpStorage` gets `If-Match` and `If-None-Match` ([migrating](docs/migrating.md)).
