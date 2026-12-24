---
audience: sites
kind: feature
---

A word, a name or a value in a playground's fence that nothing takes is said when the site builds, with the file and the fence: a misspelt `readonly`, a refused `id`, an option the site does not allow, a language the playgrounds do not have. `mistakes: "error"` fails the build, `"off"` says nothing, and `otherWords` lists what other tools read from a fence. The Markdown plugins and the Astro integration take both, and `paidia pages` as `--mistakes` and `--other-words`.
