---
audience: sites
kind: fix
---

A playground fence works in MDX: an `.mdx` page in Astro (Sätteri and the unified processor) and `@mdx-js/mdx` (3.1 and later) with the remark or the rehype plugin give the same playground as a `.md` page. The build had failed with "Cannot compile a `raw` node". A `.md` file that `@mdx-js/mdx` compiles has its playgrounds too; it had lost them without a word.
