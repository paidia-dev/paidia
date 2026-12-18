---
audience: sites
kind: fix
---

`--frame-ancestors` (and `frameAncestors` of `rulesFor`, `serveDirectory` and the integrations) refuses a `;`, a `,`, a line break or NUL with a `TypeError`, as `--embed-ancestors` did: such a value added a directive or a header line. `base` is refused when a segment holds other characters than letters, digits and `-._~%@+`, and `cdnAdditions` (`paidia headers --cdn`) refuses a `cdn` that is not an http(s) URL prefix and a `connect` that is not one source.
