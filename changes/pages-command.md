---
audience: sites
kind: breaking
---

One command finishes the playgrounds of a built site's pages: `paidia pages <site> <playgrounds>` answers their notes and computes their outputs, in that order, and starts each language once. It takes the place of `paidia annotate` and `paidia precompute`, `--only <step>` does one step, and `buildPages()` of `@paidia/core/build` is the same from a script. With `--engines` or `--remote` the languages the remote holds run through it and the others in the build's own process. If anything is wrong, every problem is said and no page is changed ([docs/building.md](docs/building.md#a-built-sites-pages)).
