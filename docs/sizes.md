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
| `below-fold` | 12900 | 193960 | 15251 | – | 222111 |
| `upgrade` | 21825 | 186739 | 15251 | – | 223815 |
| `run` | 83448 | – | 0 | – | 83448 |
| `parts` | 85490 | – | 0 | – | 85490 |
| `readonly-none` | 85490 | – | 0 | 138663 | 224153 |
| `plain` | 87245 | – | 0 | – | 87245 |
| `basic` | 206860 | – | 0 | – | 206860 |
| `full` | 206860 | – | 15251 | – | 222111 |
| `headless` | – | – | – | – | – |
| `embed` | 219356 | – | 1836 | – | 221192 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12900 |
| `static-sheet` | 1169 |
| `upgrade` | 8925 |
| `controls` | 15050 |
| `snapshot` | 3138 |
| `pane` | 9589 |
| `playground` | 53618 |
| `html` | 1836 |
| `diagnose` | 555 |
| `control` | 8724 |
| `output` | 1620 |
| `item-host` | 615 |
| `view-code` | 1292 |
| `view-table` | 245 |
| `view-tree` | 939 |
| `view-diagnostics` | 769 |
| `view-verdicts` | 487 |
| `view-graph` | 3286 |
| `view-svg` | 926 |
| `view-frame` | 2462 |
| `site-view` | 711 |
| `remote-notice` | 789 |
| `pane-toolbar` | 2369 |
| `items` | 9915 |
| `highlighter` | 20791 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1441 |
| `editor-plain` | 2356 |
| `editor-basic` | 102016 |
| `editor-lsp` | 7650 |
| `lsp-editor` | 352 |
| `editor-capable` | 965 |
| `editor-refactor` | 1428 |
| `degradations` | 234 |
| `lsp` | 7249 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2578 |
| `bands` | 1139 |
| `marks-sheet` | 854 |
| `diff-host` | 334 |
| `marks-editor` | 777 |
| `editor-markers` | 2708 |
| `diff` | 1496 |
| `compare` | 1820 |
| `cells` | 747 |
| `remote` | 566 |
| `autorun` | 257 |
| `input` | 1113 |
| `argv` | 387 |
| `input-live` | 808 |
| `input-line` | 1087 |
| `input-fields` | 1041 |
| `control-copy` | 1249 |
| `control-download` | 1553 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 332 |
| `storage-codec` | 1597 |
| `stored` | 869 |
| `share` | 491 |
| `session` | 1440 |
| `session-chip` | 500 |
| `markdown` | 16478 |
| `editor-vim` | 35907 |
| `launch-remote` | 2420 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 13626 |
| `highlight` | 35720 |
| `highlight-build` | 53778 |
| `items-api` | 6874 |
| `highlight-sheet` | 3529 |
| `loader` | 2259 |
| `embed` | 11597 |
