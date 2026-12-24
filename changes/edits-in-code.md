---
audience: sites
kind: fix
---

Formatting works beside a prelude also where the language server answers with the whole document: the reader's code takes its form and the rest stays. Write the prelude as the formatter leaves it: if the formatter would change more than spaces and line breaks in it, nothing is formatted. A rename or a code action that would also change code the reader cannot edit changes nothing, and the editor says so.
