---
audience: sites
kind: feature
---

Frame documents are served with a deny-all `Permissions-Policy` (every documented feature, empty allowlist) beside their policy. Regenerate the `_headers`, nginx or Caddy file with `paidia headers` and deploy it; a host with no headers is unaffected.
