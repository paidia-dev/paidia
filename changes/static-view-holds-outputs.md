---
audience: sites
kind: fix
---

`static.css` keeps the place of the tabs and the empty output pane from the first paint, so a page no longer moves when a playground mounts. Set `tabs="none"` on a playground of a package that has no outputs: the sheet cannot know it.
