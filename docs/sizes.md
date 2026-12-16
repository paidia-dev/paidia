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
| `below-fold` | 11926 | 191184 | 15425 | – | 218535 |
| `upgrade` | 20864 | 183952 | 15425 | – | 220241 |
| `run` | 79729 | – | 0 | – | 79729 |
| `parts` | 81761 | – | 0 | – | 81761 |
| `readonly-none` | 81761 | – | 0 | 138806 | 220567 |
| `plain` | 83532 | – | 0 | – | 83532 |
| `basic` | 203110 | – | 0 | – | 203110 |
| `full` | 203110 | – | 15425 | – | 218535 |
| `headless` | – | – | – | – | – |
| `embed` | 212927 | – | 1836 | – | 214763 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11926 |
| `static-sheet` | 1169 |
| `upgrade` | 8938 |
| `controls` | 14242 |
| `snapshot` | 4076 |
| `pane` | 8894 |
| `playground` | 48149 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8447 |
| `output` | 1602 |
| `item-host` | 710 |
| `view-code` | 1371 |
| `view-table` | 241 |
| `view-tree` | 828 |
| `view-diagnostics` | 769 |
| `view-verdicts` | 492 |
| `view-graph` | 3199 |
| `view-svg` | 925 |
| `view-frame` | 2358 |
| `site-view` | 715 |
| `remote-notice` | 789 |
| `pane-toolbar` | 2226 |
| `items` | 6778 |
| `highlighter` | 20815 |
| `catalogue-check` | 867 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1445 |
| `editor-plain` | 2358 |
| `editor-basic` | 101957 |
| `editor-lsp` | 7703 |
| `lsp-editor` | 412 |
| `editor-capable` | 966 |
| `editor-refactor` | 1428 |
| `degradations` | 225 |
| `lsp` | 7310 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2633 |
| `bands` | 1147 |
| `marks-sheet` | 863 |
| `diff-host` | 334 |
| `marks-editor` | 816 |
| `editor-markers` | 2712 |
| `diff` | 916 |
| `compare` | 1835 |
| `cells` | 683 |
| `remote` | 574 |
| `autorun` | 264 |
| `input` | 1073 |
| `argv` | 392 |
| `input-fields` | 972 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 333 |
| `storage-codec` | 1578 |
| `stored` | 863 |
| `share` | 477 |
| `markdown` | 16478 |
| `editor-vim` | 35931 |
| `launch-remote` | 2302 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12674 |
| `highlight` | 35640 |
| `highlight-build` | 53697 |
| `items-api` | 6666 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9817 |
