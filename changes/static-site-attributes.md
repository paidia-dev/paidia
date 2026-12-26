---
audience: sites
kind: breaking
---

`renderStatic` throws a `TypeError` where an attribute of the site's own, such as `chrome` or `toolbar`, is in the first argument's `attributes`: it was left out without a word. It goes into the `attributes` of the second.
