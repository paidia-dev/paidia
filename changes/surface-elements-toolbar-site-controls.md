---
audience: sites
kind: fix
---

`toolbar` draws a site's control (`defineControl`) by its name, also one defined after the element mounted; any other unknown name is left out with one console warning.
