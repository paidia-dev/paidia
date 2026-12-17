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
| `below-fold` | 12930 | 195035 | 15546 | – | 223511 |
| `upgrade` | 21895 | 187771 | 15546 | – | 225212 |
| `run` | 84670 | – | 0 | – | 84670 |
| `parts` | 86706 | – | 0 | – | 86706 |
| `readonly-none` | 86706 | – | 0 | 138841 | 225547 |
| `plain` | 89428 | – | 0 | – | 89428 |
| `basic` | 207965 | – | 0 | – | 207965 |
| `full` | 207965 | – | 15546 | – | 223511 |
| `headless` | – | – | – | – | – |
| `embed` | 220590 | – | 1836 | – | 222426 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12930 |
| `static-sheet` | 1169 |
| `upgrade` | 8965 |
| `controls` | 15078 |
| `snapshot` | 3166 |
| `pane` | 9633 |
| `playground` | 54765 |
| `html` | 1836 |
| `diagnose` | 555 |
| `control` | 8713 |
| `output` | 1617 |
| `item-host` | 671 |
| `view-code` | 1295 |
| `view-table` | 239 |
| `view-tree` | 950 |
| `view-diagnostics` | 779 |
| `view-verdicts` | 491 |
| `view-graph` | 3297 |
| `view-svg` | 926 |
| `view-frame` | 2468 |
| `site-view` | 711 |
| `remote-notice` | 791 |
| `pane-toolbar` | 2366 |
| `items` | 9952 |
| `highlighter` | 20791 |
| `catalogue-check` | 873 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1443 |
| `editor-plain` | 3315 |
| `editor-lines` | 743 |
| `editor-basic` | 101897 |
| `editor-lsp` | 7649 |
| `lsp-editor` | 361 |
| `editor-capable` | 967 |
| `editor-refactor` | 1429 |
| `degradations` | 230 |
| `lsp` | 7536 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2583 |
| `bands` | 1141 |
| `marks-sheet` | 855 |
| `diff-host` | 334 |
| `marks-editor` | 770 |
| `editor-markers` | 2712 |
| `diff` | 1480 |
| `compare` | 1831 |
| `cells` | 740 |
| `remote` | 566 |
| `autorun` | 270 |
| `input` | 1127 |
| `argv` | 408 |
| `input-live` | 807 |
| `input-line` | 1090 |
| `input-fields` | 1031 |
| `control-copy` | 1239 |
| `control-download` | 1553 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 328 |
| `storage-codec` | 1597 |
| `stored` | 865 |
| `share` | 489 |
| `session` | 1427 |
| `session-chip` | 496 |
| `markdown` | 16478 |
| `editor-vim` | 35917 |
| `launch-remote` | 2406 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 13656 |
| `highlight` | 35764 |
| `highlight-build` | 53817 |
| `items-api` | 6900 |
| `highlight-sheet` | 3529 |
| `loader` | 2259 |
| `embed` | 11651 |
