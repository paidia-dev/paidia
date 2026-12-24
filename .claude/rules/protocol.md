---
paths:
  - "packages/protocol/**"
  - "schemas/**"
  - "docs/protocol.md"
  - "packages/worker/**"
  - "packages/conformance/**"
---

# The language-package protocol

The protocol is the contract with every language package, including ones written in other
repositories. The author approved version 1 on 2026-11-30 (D2–D4, `docs/decisions/`).

- **Additive changes are yours; breaking ones are the author's.** A new optional field,
  kind, probe or method within version 1: make it, and record it in a decision
  (`docs/decisions/`). Anything that breaks an existing package: ask first.
- **A method is a row of `METHOD`** (`packages/protocol/methods.ts`, D133), with its real schemas;
  nothing else sends or serves one. A question to a language server also has a row of `QUERIES`
  (`queries.ts`, D215): its answer, and the capability its handler turns on.
- **A member of a run's parameters that carries text** goes into the table `WHOSE` of
  `packages/kernel/connection.test.ts`, with whose words it carries: somebody else's need the reader's press.
- **Three places, one change.** The types and validators (`packages/protocol`), the prose
  (`docs/protocol.md`) and the JSON Schemas (`schemas/`, regenerated with
  `node packages/protocol/write-schemas.ts`) change in the same commit. The tables of methods
  and a run's members in `docs/protocol.md` are printed from `methods.ts`, in the commit of printed files:
  `node packages/adapters/gen/write.ts --write`.
- **Additive within version 1.** New optional fields, kinds or probes only. A host ignores
  what it does not know, so never make a new field required. Anything breaking is version 2
  (`docs/protocol.md` §7).
- **Additions are negotiated** (D78). Each side lists its `features` in
  `experimental.playground`; a host sends nothing the worker did not name, and a worker asks
  nothing the host did not name. Use the names of D78's table. `docs/protocol.md` §7.1 has one table
  of all additions (shape, negotiated by, what an old host does, what an old package does):
  a new addition adds its row. One that cannot be optional is version 2. A worker's
  features are read from the one that serves the outputs. Nothing the manifest says is said again on the
  wire (D210).
- **A run says when it begins** (D180): a worker without `serve()` sends `playground/items` with no
  items (`docs/protocol.md` §4.4).
- **The kit follows the protocol.** A new rule gets a check in `packages/conformance/kit.ts`,
  and a failing case in `kit.test.ts`.
- **The echo fixture** (`packages/conformance/fixtures/echo`) is written by hand, without
  this repo's libraries, on purpose: it shows a worker in any language can conform. Keep it
  that way.
