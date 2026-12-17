---
audience: sites
kind: feature
---

The Markdown plugins (`@paidia/core/remark`, `/rehype`, `/markdown-it`) and the Astro integration take
`script: false`, which leaves out the element's script tag: for a page whose own bundle imports
`@paidia/core/element/define`, where a second copy fails with `two-copies` (`docs/fences.md`). A
wrapper beside the tag needs no change: it uses the tag's elements.
