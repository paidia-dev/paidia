---
audience: sites
kind: fix
---

The framed embed's `ready` fails with `EmbedError` `timeout` when its page says nothing for 10 s (a wrong `page` URL, a directory built without `--embed-page`, a policy without `frame-src`); it waited for ever.
