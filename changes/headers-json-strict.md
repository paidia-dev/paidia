---
audience: sites
kind: fix
---

`paidia headers`, `serve`, `verify` and the integrations refuse a `headers.json` whose rule holds a
pattern that is not a plain path in the directory (`*` only at the end, no `:name`, no `%`) or that
matches a path another matches, a header name other than letters, digits and `-` or set twice in one
rule (in any case), a value other than printable ASCII and tabs, a frame's or the embed page's rule
not where the build puts it or whose `Content-Security-Policy` is missing or names `frame-ancestors`
anywhere, or a `page` other than what the build writes. The error names the rule and the field.
`pageAdditions` and `headersData` throw a `TypeError` for a `connectSrc` source that is not an
http(s) or ws(s) origin (lower case, no default port). `verify` holds each frame's served policy to
its kind's on nginx and Caddy too. A directory the build wrote is unchanged.
