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
| `below-fold` | 8940 | 181811 | 15150 | – | 205901 |
| `upgrade` | 18675 | 173687 | 15150 | – | 207512 |
| `run` | 70458 | – | 0 | – | 70458 |
| `parts` | 72202 | – | 0 | – | 72202 |
| `readonly-none` | 72202 | – | 0 | 135443 | 207645 |
| `plain` | 72600 | – | 0 | – | 72600 |
| `basic` | 190751 | – | 0 | – | 190751 |
| `full` | 190751 | – | 15150 | – | 205901 |
| `headless` | – | – | – | – | – |
| `embed` | 199422 | – | 0 | – | 199422 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8940 |
| `static-sheet` | 1169 |
| `upgrade` | 9735 |
| `controls` | 10769 |
| `pane` | 13651 |
| `playground` | 42029 |
| `control` | 1744 |
| `output` | 1297 |
| `item-host` | 592 |
| `view-code` | 1202 |
| `view-table` | 230 |
| `view-tree` | 701 |
| `view-diagnostics` | 759 |
| `view-verdicts` | 331 |
| `view-graph` | 2819 |
| `view-svg` | 817 |
| `view-frame` | 2097 |
| `site-view` | 1086 |
| `remote-notice` | 456 |
| `pane-toolbar` | 477 |
| `items` | 6336 |
| `highlighter` | 17355 |
| `catalogue-check` | 975 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2142 |
| `editor-basic` | 102938 |
| `editor-lsp` | 7793 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1431 |
| `degradations` | 312 |
| `lsp` | 7357 |
| `site-features` | 692 |
| `editor-extensions` | 277 |
| `marks` | 2590 |
| `bands` | 1137 |
| `marks-sheet` | 854 |
| `diff-host` | 334 |
| `editor-markers` | 2790 |
| `diff` | 918 |
| `compare` | 1807 |
| `cells` | 693 |
| `remote` | 912 |
| `autorun` | 790 |
| `input` | 1025 |
| `argv` | 337 |
| `input-fields` | 1075 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 295 |
| `storage-codec` | 1529 |
| `stored` | 862 |
| `share` | 491 |
| `markdown` | 10556 |
| `editor-vim` | 35945 |
| `launch-remote` | 2293 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9420 |
| `highlight` | 30408 |
| `highlight-build` | 48415 |
| `items-api` | 7641 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8671 |
