---
audience: sites
kind: fix
---

A text that a page writes back into a playground's `<pre><code>` as it hears it is never the page's own: Reset, a
form's reset and `defaultValue` keep the text that the page wrote itself, and a share link's program written back so
stays foreign. Before, a form's reset, or Reset after a changed `language`, could make that program the site's.
