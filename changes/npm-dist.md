---
audience: sites
kind: breaking
---
The npm package `@paidia/core` has a tree for bundlers, `dist/`, and the exports of the model, the elements and the tools point into it; the framework packages import them. A bundled site now holds one copy of CodeMirror, so `configure({ editorExtensions })` takes the site's own extensions, and one of Paidia, so `configure()` from `@paidia/core` reaches the elements. The playgrounds directory of a bundled page is `/paidia/` unless `configure({ base })` says another. The package's `cdn/` holds the files for a page with no bundler.
