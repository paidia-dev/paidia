---
audience: sites
kind: breaking
---

`embed.js` reads its `data-*` only from its one tag in `<head>`: a second tag with its `src`, or
its tag in `<body>`, configures nothing and logs why. `data-frames` takes `inline` or `auto`; a
URL of copied frame documents is set from the site's own script, `defineFrom()` then
`configure({ frames })`. `data-sources` resolve against the page's address, never a `<base>`
element (`docs/migrating.md`).
