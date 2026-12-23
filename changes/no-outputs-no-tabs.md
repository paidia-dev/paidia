---
audience: sites
kind: fix
---

The Markdown plugins and the Astro integration write `tabs="none"` for a language whose package has no outputs, so the page no longer moves when such a playground loads.
