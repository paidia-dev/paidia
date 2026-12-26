---
audience: sites
kind: fix
---

In a site bundled with webpack a reader whose page is older than the site is told to load it again, as elsewhere: the
framework asked for an address that no page can fetch.
