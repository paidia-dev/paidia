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
| `below-fold` | 8593 | 178216 | 14808 | – | 201617 |
| `upgrade` | 18136 | 170281 | 14808 | – | 203225 |
| `run` | 66661 | – | 0 | – | 66661 |
| `parts` | 68413 | – | 0 | – | 68413 |
| `readonly-none` | 68413 | – | 0 | 134956 | 203369 |
| `plain` | 68785 | – | 0 | – | 68785 |
| `basic` | 186809 | – | 0 | – | 186809 |
| `full` | 186809 | – | 14808 | – | 201617 |
| `headless` | – | – | – | – | – |
| `embed` | 195487 | – | 0 | – | 195487 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8593 |
| `static-sheet` | 1169 |
| `upgrade` | 9543 |
| `controls` | 10157 |
| `pane` | 13524 |
| `playground` | 38984 |
| `control` | 1752 |
| `output` | 1305 |
| `item-host` | 595 |
| `view-code` | 1207 |
| `view-table` | 230 |
| `view-tree` | 700 |
| `view-diagnostics` | 766 |
| `view-verdicts` | 330 |
| `view-graph` | 2818 |
| `view-svg` | 819 |
| `view-frame` | 2089 |
| `site-view` | 1091 |
| `remote-notice` | 363 |
| `pane-toolbar` | 474 |
| `items` | 6212 |
| `highlighter` | 17270 |
| `catalogue-check` | 831 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2124 |
| `editor-basic` | 102878 |
| `editor-lsp` | 7795 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1425 |
| `degradations` | 313 |
| `lsp` | 7013 |
| `site-features` | 688 |
| `editor-extensions` | 277 |
| `marks` | 2586 |
| `bands` | 1145 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `editor-markers` | 2774 |
| `diff` | 917 |
| `compare` | 1814 |
| `cells` | 702 |
| `remote` | 850 |
| `autorun` | 793 |
| `input` | 1030 |
| `argv` | 347 |
| `input-fields` | 1078 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 292 |
| `storage-codec` | 1529 |
| `stored` | 864 |
| `share` | 496 |
| `markdown` | 10556 |
| `editor-vim` | 35933 |
| `launch-remote` | 2278 |
| `sandbox-network` | 475 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9105 |
| `highlight` | 29800 |
| `highlight-build` | 47808 |
| `items-api` | 7569 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8678 |
