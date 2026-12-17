---
audience: sites
kind: fix
---

The built-in `text/html` renderer now drops `<meta>` and `<base>` as it drops `<link>`, so a worker's HTML cannot refresh the renderer frame to another address. The page removes a renderer frame that loads a second document and shows the item's text alternative, and an item of foreign code (a share link, a loaded program) is drawn only by the framework's views and the built-in `text/html` renderer, never a package's own. Keep `frame-src` in the page's policy where `renderers` is lowered.
