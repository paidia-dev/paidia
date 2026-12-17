---
audience: sites
kind: breaking
---

`embed.js` reads its `data-*` only from its one tag in `<head>`: a second tag with its `src`, or
its tag in `<body>`, configures nothing and logs why. `data-frames` takes `inline` or `auto`; a
URL of copied frame documents is set from the site's own script, `defineFrom()` then
`configure({ frames })`. `data-sources` resolve against the page's address, never a `<base>`
element (`docs/migrating.md`). `define.js` reads `data-upgrade` only from the one script in `<head>` that loads it: a second such script, or one in the body, upgrades nothing and says so in the console. A network origin with `;`, `,`, `"` or `'` in its host is refused.
