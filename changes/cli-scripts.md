---
audience: languages
kind: breaking
---

`packages/build/site.ts`, `packages/build/verify.ts`, `packages/conformance/exercises.ts` and `packages/conformance/cli.ts` are no longer programs: run `paidia site`, `paidia verify`, `paidia exercises` and `paidia check` (`docs/migrating.md`). `paidia site` takes `--sandbox <json>`, every switch as one object.
