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
| `below-fold` | 8709 | 179734 | 15132 | – | 203575 |
| `upgrade` | 18289 | 171761 | 15132 | – | 205182 |
| `run` | 68315 | – | 0 | – | 68315 |
| `parts` | 70067 | – | 0 | – | 70067 |
| `readonly-none` | 70067 | – | 0 | 135260 | 205327 |
| `plain` | 70433 | – | 0 | – | 70433 |
| `basic` | 188443 | – | 0 | – | 188443 |
| `full` | 188443 | – | 15132 | – | 203575 |
| `headless` | – | – | – | – | – |
| `embed` | 197109 | – | 0 | – | 197109 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8709 |
| `static-sheet` | 1169 |
| `upgrade` | 9580 |
| `controls` | 10501 |
| `pane` | 13613 |
| `playground` | 40192 |
| `control` | 1752 |
| `output` | 1302 |
| `item-host` | 592 |
| `view-code` | 1205 |
| `view-table` | 232 |
| `view-tree` | 712 |
| `view-diagnostics` | 775 |
| `view-verdicts` | 333 |
| `view-graph` | 2826 |
| `view-svg` | 820 |
| `view-frame` | 2094 |
| `site-view` | 1084 |
| `remote-notice` | 460 |
| `pane-toolbar` | 474 |
| `items` | 6207 |
| `highlighter` | 17384 |
| `catalogue-check` | 973 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2118 |
| `editor-basic` | 102744 |
| `editor-lsp` | 7776 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1427 |
| `degradations` | 313 |
| `lsp` | 7356 |
| `site-features` | 691 |
| `editor-extensions` | 277 |
| `marks` | 2583 |
| `bands` | 1134 |
| `marks-sheet` | 853 |
| `diff-host` | 334 |
| `editor-markers` | 2773 |
| `diff` | 922 |
| `compare` | 1805 |
| `cells` | 696 |
| `remote` | 911 |
| `autorun` | 794 |
| `input` | 1032 |
| `argv` | 350 |
| `input-fields` | 1073 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 291 |
| `storage-codec` | 1529 |
| `stored` | 863 |
| `share` | 488 |
| `markdown` | 10556 |
| `editor-vim` | 35935 |
| `launch-remote` | 2281 |
| `sandbox-network` | 475 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9197 |
| `highlight` | 30085 |
| `highlight-build` | 48125 |
| `items-api` | 7609 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8666 |
