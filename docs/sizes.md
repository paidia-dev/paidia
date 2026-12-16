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
| `below-fold` | 11913 | 191607 | 15437 | – | 218957 |
| `upgrade` | 20846 | 184377 | 15437 | – | 220660 |
| `run` | 80103 | – | 0 | – | 80103 |
| `parts` | 82145 | – | 0 | – | 82145 |
| `readonly-none` | 82145 | – | 0 | 138854 | 220999 |
| `plain` | 83902 | – | 0 | – | 83902 |
| `basic` | 203520 | – | 0 | – | 203520 |
| `full` | 203520 | – | 15437 | – | 218957 |
| `headless` | – | – | – | – | – |
| `embed` | 213511 | – | 1836 | – | 215347 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11913 |
| `static-sheet` | 1169 |
| `upgrade` | 8933 |
| `controls` | 14401 |
| `snapshot` | 4076 |
| `pane` | 9052 |
| `playground` | 48221 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8569 |
| `output` | 1611 |
| `item-host` | 701 |
| `view-code` | 1390 |
| `view-table` | 240 |
| `view-tree` | 838 |
| `view-diagnostics` | 773 |
| `view-verdicts` | 495 |
| `view-graph` | 3204 |
| `view-svg` | 925 |
| `view-frame` | 2358 |
| `site-view` | 708 |
| `remote-notice` | 795 |
| `pane-toolbar` | 2257 |
| `items` | 6779 |
| `highlighter` | 20815 |
| `catalogue-check` | 870 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1441 |
| `editor-plain` | 2358 |
| `editor-basic` | 101997 |
| `editor-lsp` | 7705 |
| `lsp-editor` | 418 |
| `editor-capable` | 963 |
| `editor-refactor` | 1434 |
| `degradations` | 234 |
| `lsp` | 7314 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2634 |
| `bands` | 1143 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `marks-editor` | 816 |
| `editor-markers` | 2712 |
| `diff` | 915 |
| `compare` | 1833 |
| `cells` | 744 |
| `remote` | 576 |
| `autorun` | 256 |
| `input` | 1081 |
| `argv` | 387 |
| `input-fields` | 976 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 341 |
| `storage-codec` | 1578 |
| `stored` | 863 |
| `share` | 473 |
| `session` | 1426 |
| `session-chip` | 502 |
| `markdown` | 16478 |
| `editor-vim` | 35957 |
| `launch-remote` | 2293 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12661 |
| `highlight` | 35637 |
| `highlight-build` | 53693 |
| `items-api` | 6666 |
| `highlight-sheet` | 3495 |
| `loader` | 1636 |
| `embed` | 9991 |
