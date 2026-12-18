---
audience: sites
kind: fix
---

`paidia headers`, `serve`, `verify` and the integrations refuse a `headers.json` whose rule holds
a pattern that is not a plain path in the directory (`*` only at the end, no `:name`, no `%`) or
that matches a path another matches, a header name other than letters, digits and `-`, a value
other than printable ASCII and tabs, a frame's or the embed page's rule not where the build puts
it or whose `Content-Security-Policy` is missing or has `frame-ancestors`, or a `page` other than
what the build writes. The error names the rule and the field. `verify` holds each frame's served
policy to its kind's on nginx and Caddy too. A directory the build wrote is unchanged.
