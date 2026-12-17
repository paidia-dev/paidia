---
audience: languages
kind: breaking
---

`@paidia/protocol` lists its names by hand: the wire (the manifest, JSON-RPC, the methods, the items and their validators, framing, tickets and `PlaygroundError`), where it had every name of its modules. The schema combinators (`object`, `make`, `refine`, …), `freeze`, the byte accounting of the index and the limits' arithmetic are not exported, and the subpaths `@paidia/protocol/schema`, `/text`, `/outputs` and the other modules are gone; `@paidia/protocol/internal` holds everything for the framework's own packages, outside the semver guarantee (`docs/building.md`).
