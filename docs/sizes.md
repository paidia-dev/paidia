# Sizes

What a page downloads of the elements, in brotli bytes (quality 11), as last recorded by
`node packages/element/sizes.ts <element-dir> --write` (do not edit it by hand). Without
`--write` the command prints the same numbers for a build, each with its change against this
file. No check fails for a size: [`docs/plan.md`](plan.md) D131.

## Tested configurations

The elements' script that each page of [`modules.md`](modules.md#tested-configurations)
fetches in each phase, with the package `echo`. The files are those of
`tests/golden/configurations/`. A page with no number has its script written by a bundler,
with the elements inside; the `configurations` test prints its bytes.

| Configuration | parse | near | active | edit | total |
|---|---:|---:|---:|---:|---:|
| `static` | 0 | – | – | – | 0 |
| `below-fold` | 8679 | 178491 | 14814 | – | 201984 |
| `upgrade` | 18225 | 170550 | 14814 | – | 203589 |
| `run` | 67062 | – | 0 | – | 67062 |
| `parts` | 68815 | – | 0 | – | 68815 |
| `readonly-none` | 68815 | – | 0 | 134922 | 203737 |
| `plain` | 69194 | – | 0 | – | 69194 |
| `basic` | 187170 | – | 0 | – | 187170 |
| `full` | 187170 | – | 14814 | – | 201984 |
| `headless` | – | – | – | – | – |
| `embed` | 195848 | – | 0 | – | 195848 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8679 |
| `static-sheet` | 1169 |
| `upgrade` | 9546 |
| `controls` | 10343 |
| `pane` | 13566 |
| `playground` | 39177 |
| `control` | 1753 |
| `output` | 1297 |
| `item-host` | 594 |
| `view-code` | 1204 |
| `view-table` | 228 |
| `view-tree` | 698 |
| `view-diagnostics` | 763 |
| `view-verdicts` | 330 |
| `view-graph` | 2823 |
| `view-svg` | 818 |
| `view-frame` | 2089 |
| `site-view` | 1084 |
| `remote-notice` | 454 |
| `pane-toolbar` | 475 |
| `items` | 6217 |
| `highlighter` | 17270 |
| `catalogue-check` | 840 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2132 |
| `editor-basic` | 102838 |
| `editor-lsp` | 7801 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1432 |
| `degradations` | 312 |
| `lsp` | 7013 |
| `site-features` | 691 |
| `editor-extensions` | 277 |
| `marks` | 2588 |
| `bands` | 1140 |
| `marks-sheet` | 854 |
| `diff-host` | 334 |
| `editor-markers` | 2776 |
| `diff` | 918 |
| `compare` | 1805 |
| `cells` | 704 |
| `remote` | 911 |
| `autorun` | 792 |
| `input` | 1024 |
| `argv` | 349 |
| `input-fields` | 1070 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 289 |
| `storage-codec` | 1529 |
| `stored` | 864 |
| `share` | 492 |
| `markdown` | 10556 |
| `editor-vim` | 35946 |
| `launch-remote` | 2278 |
| `sandbox-network` | 475 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9194 |
| `highlight` | 29939 |
| `highlight-build` | 47947 |
| `items-api` | 7569 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8678 |
