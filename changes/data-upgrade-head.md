---
audience: sites
kind: breaking
---

`define.js` reads `data-upgrade` only from the one script in `<head>` that loads it, as `embed.js`
reads its `data-*`: a second such script, or one in the body, upgrades nothing and says so in the
console; move the tag into `<head>`, once. A network origin with `;`, `,`, `"` or `'` in its host
is refused.
