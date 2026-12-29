---
paths:
  - "packages/kernel/**"
  - "packages/core/**"
  - "packages/protocol/**"
  - "packages/conformance/**"
  - "packages/testing/**"
---

# The walls of the kernel and the model

- **The kernel's wall** (`docs/decisions/D111.md`). Outside `packages/kernel`, import only
  `kernel/index.ts`; `packages/conformance` and `packages/testing` may also import
  `kernel/node.ts`, and no browser code may (the element build fails a chunk that holds it).
  A page reaches an engine only through a `Connection` from `open()`, whose paths admit what
  they send (`kernel/admit.ts`). Biome fails any other import of a kernel file. Two exceptions:
  `sandbox/switch.ts`, which takes three files' types (D132), and tests with the helpers
  `core/lsp-fake.ts`, `core/kernel-fake.ts` and `core/features/node-rig.ts`. Inside the kernel,
  only `node.ts` and tests import `rpc.ts`, the raw JSON-RPC driver for code under Node. A new export of
  `index.ts` changes the list in `kernel/index.test.ts`: never a port, a frame, a launcher, an
  engine or a writable setting. What goes with a document's text (`playground/documentContext`,
  D179) goes through `sync()` alone, as its third argument: the kernel admits the text and the
  files together, or sends neither. The reason of an abort says how a run ends (D180):
  `SUPERSEDED` gives it up, as an edit or a newer run came, and its worker has the rest of the
  limit; any other ends it on purpose, and the workers restart if it goes on for a second, or for
  less while a run that somebody asked for waits behind it.
- **The model's wall** (D137). Outside `packages/core/model/`, import only its `model.ts`,
  `feature.ts`, `events.ts` and `types.ts`; a feature (`core/features/`) also `core-port.ts`, and
  `features/cells.ts`, `linked-files.ts` and `needed.ts` also `source.ts`. A `Why` or a `provenance:` is written only in
  `core/model/document.ts` (`no-why.grit`).
- **A method is a row** (`docs/decisions/D133.md`). Between the page and a worker, send and serve by
  the rows of `METHOD`, through `call`, `tell` and `on` of a connection. Its sender, admission,
  limits and schemas are read from the row. Two Biome plugins fail a comparison with a method's
  name (`no-method-compare.grit`) and a `JSON.parse` in the kernel (`no-message-parse.grit`).
