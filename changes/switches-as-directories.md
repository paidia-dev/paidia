---
audience: sites
kind: breaking
---

`configure({ sandbox })` no longer takes `level` (it only ever took `"frame"`). After the first engine starts a later call may make a switch stricter (a shorter `network` list, fewer `renderers`, `consent: "ask"`); a wider value is still `sandbox-frozen`. A page that sets `network` or `renderers` downloads that switch's small page chunk with its first engine, and a page that sets neither downloads none. See [the migration table](../docs/migrating.md).
