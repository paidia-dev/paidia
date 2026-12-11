---
audience: sites
kind: fix
---

Under an `integrity` pin nothing loads unchecked: a package the pinned index lists without a
hash, or any file on a page without `crypto.subtle` (not https), is refused. A package a playground
read before `configure()` set the pin starts no engine from that read, and loads its grammar as
the pinned directory says. Under `embed.js` or `defineFrom()` with no source, the elements' own
directory on another origin is read only with `configure({ integrity })`: name the languages'
directories in `data-sources` or `sources`.
