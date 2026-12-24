---
audience: sites
kind: breaking
---

An output grows to 24 lines and then scrolls in itself; as a program asks for a line, the end of its output is in view. `--pg-output-max-height` moves the limit, and `none` lifts it:
`paidia-playground, paidia-output { --pg-output-max-height: none }`.
See [`docs/migrating.md`](docs/migrating.md).
