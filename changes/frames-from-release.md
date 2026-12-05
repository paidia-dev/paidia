---
audience: sites
kind: breaking
---

A page opens only its own elements' frame documents: the default base's, the copies
`configure({ frames })` names, or the text `embed.js` and `defineFrom()` pin. A language
package's `index.json` no longer chooses them, and a frame on another origin than the page is
inline or the error `frame-blocked`, never served by URL. `index.json` paths must stay inside
their directory, and `paidia verify` fails a frame document that is not the framework's
(`docs/migrating.md`).
