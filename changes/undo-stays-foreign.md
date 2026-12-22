---
audience: sites
kind: fix
---

After Reset, or new code from the site, took the place of a program from a share link, an undo in the editor brought that program back as the reader's own: the site's `run()` ran it in the page's engine, and storage kept it as the reader's. An undo or redo that goes back to before the replacement now makes the code `foreign` again, so it waits for the reader's press; in the `plain` editor every undo or redo does. The site's `code =`, or the element's `value` or children, with a foreign text that a playground of the page held before keeps it `foreign` too, also after several others and over a change of `language`, unless `loadText(text, { provenance: "page" })` says it is the site's. It also stays `foreign` where the editor does not take the text the site sets. An editor of the site's own (`attach(host, { editor })`) says that a change is a step of its history with the new fourth argument of `onLocalChange`, `history`; with `markHistory()` it says so only of a step that goes back to before the mark.
