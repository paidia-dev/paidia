---
audience: sites
kind: fix
---

`itemsToMarkdown` makes no block and no markup of an item's text: a program's `~~~`, `- ` or `1.` at the start of a line is escaped, and a lone carriage return is a blank. A `>`, `#` or `]` that means nothing where it stands is no longer escaped. The copy is Markdown, not MDX: do not put it into an `.mdx` page, where braces in a text are code. A bare address in a text may become a link.
