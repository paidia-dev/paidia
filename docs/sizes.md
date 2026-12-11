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
| `below-fold` | 8708 | 181216 | 15122 | – | 205046 |
| `upgrade` | 18536 | 172993 | 15122 | – | 206651 |
| `run` | 69711 | – | 0 | – | 69711 |
| `parts` | 71461 | – | 0 | – | 71461 |
| `readonly-none` | 71461 | – | 0 | 135335 | 206796 |
| `plain` | 71831 | – | 0 | – | 71831 |
| `basic` | 189924 | – | 0 | – | 189924 |
| `full` | 189924 | – | 15122 | – | 205046 |
| `headless` | – | – | – | – | – |
| `embed` | 198597 | – | 0 | – | 198597 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8708 |
| `static-sheet` | 1169 |
| `upgrade` | 9828 |
| `controls` | 10501 |
| `pane` | 13634 |
| `playground` | 41568 |
| `control` | 1750 |
| `output` | 1300 |
| `item-host` | 595 |
| `view-code` | 1206 |
| `view-table` | 234 |
| `view-tree` | 692 |
| `view-diagnostics` | 758 |
| `view-verdicts` | 334 |
| `view-graph` | 2810 |
| `view-svg` | 820 |
| `view-frame` | 2099 |
| `site-view` | 1085 |
| `remote-notice` | 461 |
| `pane-toolbar` | 475 |
| `items` | 6435 |
| `highlighter` | 17355 |
| `catalogue-check` | 973 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2120 |
| `editor-basic` | 102858 |
| `editor-lsp` | 7770 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1429 |
| `degradations` | 314 |
| `lsp` | 7352 |
| `site-features` | 691 |
| `editor-extensions` | 277 |
| `marks` | 2595 |
| `bands` | 1140 |
| `marks-sheet` | 855 |
| `diff-host` | 334 |
| `editor-markers` | 2774 |
| `diff` | 924 |
| `compare` | 1813 |
| `cells` | 697 |
| `remote` | 916 |
| `autorun` | 794 |
| `input` | 1028 |
| `argv` | 345 |
| `input-fields` | 1073 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 297 |
| `storage-codec` | 1529 |
| `stored` | 864 |
| `share` | 493 |
| `markdown` | 10556 |
| `editor-vim` | 35937 |
| `launch-remote` | 2296 |
| `sandbox-network` | 475 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9193 |
| `highlight` | 30305 |
| `highlight-build` | 48312 |
| `items-api` | 7641 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8673 |
