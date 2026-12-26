---
audience: sites
kind: fix
---

On a page that changes its content without a reload, a playground with the full editor that was taken away is freed while others
of its language stay. Each stayed in memory for as long as the language server ran.
