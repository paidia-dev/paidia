---
audience: sites
kind: fix
---

After Reset, or new code from the site, took the place of a program from a share link, an undo in the editor brought that program back as the reader's own: the site's `run()` ran it in the page's engine, and storage kept it as the reader's. An undo or redo in such a playground now makes the code `foreign` again, so it waits for the reader's press. It also stays `foreign` where the editor does not take the text the site sets. An editor of the site's own (`attach(host, { editor })`) says that a change is a step of its history with the new fourth argument of `onLocalChange`, `history`.
