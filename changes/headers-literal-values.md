---
audience: sites
kind: fix
---

`paidia headers --host caddy` no longer doubles a backslash in a header value, and refuses a value
with `{` or `}`, which Caddy reads as a placeholder, or with a backslash before a quote or at its
end. `--host nginx` refuses a value with `$`, which nginx reads as a variable, and writes a base
with a `%` escape so nginx matches it. Each error names the header and the path. The files of a
directory the build wrote are unchanged.
