---
audience: languages
kind: feature
---
`paidia package --npm` (and `lib.mkLanguageNpm`) makes a language an npm package (`cdn/` is a one-package built directory), which `paidia site` takes beside directories, and which a CDN serves. `paidia package --part-bytes` (and `mkLanguage`'s `partBytes`) sets the size at which a file is stored as parts, 16 MiB by default (it was 24 MiB parts over 25 MiB): a package with a file between 16 and 25 MiB gets a new manifest.
