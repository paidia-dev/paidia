---
audience: sites
kind: feature
---

`inputs` on a playground (present and empty, or a list of `stdin`, `argv`, `options`; a fence's `inputs`
flag and a block's `data-pg-inputs` too) shows fields below the code for an output that takes input
(`takes` or `options` in the package's manifest): its standard input, its arguments and its
options. The values reach every run, and the site's `argv` attribute sets the arguments' first
text and is sent without `inputs` too. A playground without `inputs` keeps its look and height. `copy` and `download` join the toolbar
names, `<paidia-control>` names and `commandfor` commands (`--copy`, `--download`): Copy puts the
code on the clipboard, Download saves a ZIP of the code and the package's
project files. Download is not drawn for a package from outside the site's sources.
