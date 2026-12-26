---
audience: sites
kind: feature
---

Each release's text can state the SHA-384 of the three files a page pins by hand (`cdn/embed.js`, `cdn/element/chunks.json`, `cdn/element/static.css`): `node packages/build/release-notes.ts --text <tag> <tarballs-dir>` prints the text, with the hashes from the tarball of `@paidia/core` (`docs/sites.md`).
