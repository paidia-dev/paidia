---
audience: sites
kind: breaking
---

Each playground records who wrote its code: the page, the reader, or a foreign source (a share link, another user's stored program, a collaborator's `applyChanges`). Your script's `run()` of foreign code before the reader has pressed Run now rejects with `foreign-code`; `pg.provenance` and the snapshot say which it is.
