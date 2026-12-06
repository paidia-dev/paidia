---
audience: sites
kind: fix
---

A click on your own button inside `<paidia-control>` before the control's code has loaded is no longer lost: the element keeps the last one and the control presses once it is ready, if the click was a real one no more than 5 seconds old. The Astro integration no longer injects a page script for early presses.
