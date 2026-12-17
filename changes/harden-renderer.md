---
audience: sites
kind: fix
---

A renderer now runs in a frame nested in the renderer frame, whose policy refuses every navigation of it: a meta refresh, a `location` a package's renderer sets and a link the reader clicks in `text/html` reach no host, whatever the page's policy. The built-in `text/html` renderer also drops `<meta>` and `<base>` as it drops `<link>`, and the page removes a renderer frame that loads a second document and shows the item's text alternative. An item of foreign code (a share link, a loaded program) is drawn only by the framework's views and the built-in `text/html` renderer, never a package's own.
