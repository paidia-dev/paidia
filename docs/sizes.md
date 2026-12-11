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
| `below-fold` | 8907 | 181285 | 15114 | – | 205306 |
| `upgrade` | 18653 | 173155 | 15114 | – | 206922 |
| `run` | 70540 | – | 0 | – | 70540 |
| `parts` | 72309 | – | 0 | – | 72309 |
| `readonly-none` | 72309 | – | 0 | 134766 | 207075 |
| `plain` | 72687 | – | 0 | – | 72687 |
| `basic` | 190192 | – | 0 | – | 190192 |
| `full` | 190192 | – | 15114 | – | 205306 |
| `headless` | – | – | – | – | – |
| `embed` | 199302 | – | 0 | – | 199302 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8907 |
| `static-sheet` | 1169 |
| `upgrade` | 9746 |
| `controls` | 10532 |
| `snapshot` | 5107 |
| `pane` | 8073 |
| `playground` | 42857 |
| `control` | 8305 |
| `output` | 1297 |
| `item-host` | 596 |
| `view-code` | 1271 |
| `view-table` | 239 |
| `view-tree` | 706 |
| `view-diagnostics` | 770 |
| `view-verdicts` | 335 |
| `view-graph` | 2819 |
| `view-svg` | 887 |
| `view-frame` | 2175 |
| `site-view` | 1092 |
| `remote-notice` | 462 |
| `pane-toolbar` | 2034 |
| `items` | 6340 |
| `highlighter` | 17420 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2147 |
| `editor-basic` | 102348 |
| `editor-lsp` | 7832 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1427 |
| `degradations` | 314 |
| `lsp` | 7282 |
| `site-features` | 698 |
| `editor-extensions` | 277 |
| `marks` | 2596 |
| `bands` | 1142 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `editor-markers` | 4372 |
| `diff` | 951 |
| `compare` | 1823 |
| `cells` | 701 |
| `remote` | 924 |
| `autorun` | 339 |
| `input` | 1136 |
| `argv` | 382 |
| `input-fields` | 1078 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 302 |
| `storage-codec` | 1529 |
| `stored` | 863 |
| `share` | 493 |
| `markdown` | 10556 |
| `editor-vim` | 35900 |
| `launch-remote` | 2300 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9447 |
| `highlight` | 30485 |
| `highlight-build` | 48513 |
| `items-api` | 7648 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 9110 |
