---
audience: sites
kind: feature
---

`<paidia-output output="run.figures">` shows one part of an output on its own, and `output="run proof"` or a group's name shows several in one pane, a titled section each. The program runs once, however many panes show its parts, and one Run produces everything a pane shows. `tabs` takes the same names. A package that offers a group shows it in place of the outputs it holds, where the first of them had its tab; `tabs="check run"` gives each its own tab again. A pane has its title as its accessible name, and `:state(empty)` on `<paidia-output>` says that a run left it nothing to show. `precompute` writes the static copy of a group, and `renderStatic` does with the option `declared` (the package's manifest).

What a playground asks its reader, it asks once: whether to send the code to the site's remote, and for a line the program waits for. The question stands in the `<paidia-output>` whose Run was pressed, else in the playground's own output, else in a pane the reader can see. A question the reader refused no longer comes back when they choose another tab.
