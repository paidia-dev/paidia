---
audience: languages
kind: fix
---

The test server (`paidia-test-server`, `startTestServer`) no longer closes a connection its client keeps: a request sent just as five idle seconds ran out failed with `ECONNRESET`.
