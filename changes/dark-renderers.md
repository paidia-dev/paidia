---
audience: languages
kind: fix
---

On a dark page a renderer of a package's own was a white box. Its document is now dark there, with the page's colour behind it, so text without
a colour is light. A renderer that writes dark text without a ground of its own should take the colour from `host.tokens`.
