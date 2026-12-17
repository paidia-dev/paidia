---
audience: sites
kind: feature
---

Frame documents are served with a `Permissions-Policy` that gives each of 38 features (those every tested browser knows: camera, microphone, geolocation, `sync-xhr`, payment and the rest) an empty allowlist, beside their policy. Regenerate the `_headers`, nginx or Caddy file with `paidia headers` and deploy it; a host with no headers is unaffected.
