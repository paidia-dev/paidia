---
audience: sites
kind: fix
---

Where a site lets packages' own renderers draw (`sandbox.renderers`), Chrome and Edge from version 152 on no longer open a
connection for a navigation that such a renderer tries, nor send a request for a prerender hint that it writes. The renderer frame's rule has a new header for it,
`Connection-Allowlist: ()`: render your host's file again with `paidia headers`. A host that sends no headers
keeps both.
