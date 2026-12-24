---
audience: sites
kind: breaking
---

`configure({ defaults })` and the Markdown plugins' `defaults` take every attribute that makes sense for all playgrounds:
`toolbar`, `wrap`, `keymap`, `load`, `runTimeoutMs` and the rest. The Astro integration takes `allow` and `defaults`, as every
option of the plugins. `share` and `storage` for all hold for the playgrounds that have an `id` of their own. One
playground says `false` to a flag that the site has on (`wrap="false"`, a fence's `wrap=false`), and to
`precompute: "all"` (`precompute=false`). A prop of Astro's `<Playground>` takes what the element's attribute takes
(`tabs="run.figures"`). `precomputeAll` is `precompute: "all"`, and the plugins' `readonly` is `readOnly`. See
[`docs/migrating.md`](docs/migrating.md).
