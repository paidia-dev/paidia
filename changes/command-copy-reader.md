---
audience: sites
kind: fix
---

A script's `click()` on a `commandfor` button with `command="--copy"` or `--download` no longer
copies or downloads: the browser sends a trusted `command` for it, and these commands now need
the reader's own click on the button, as `--run` does.
