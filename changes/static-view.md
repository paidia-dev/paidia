---
audience: sites
kind: feature
---

A playground can start as the page's own `<pre><code>`: wrap it in `<paidia-playground>`, put the `<pre>` before an empty element (`attach`), or call `upgrade()` on the blocks a Markdown renderer wrote. The code is readable before any script runs; link `@paidia/core/static.css` to hide the `<pre>` once the element mounts.
