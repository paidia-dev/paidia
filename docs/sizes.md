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
| `below-fold` | 8921 | 181251 | 15159 | – | 205331 |
| `upgrade` | 18650 | 173127 | 15159 | – | 206936 |
| `run` | 70056 | – | 0 | – | 70056 |
| `parts` | 71808 | – | 0 | – | 71808 |
| `readonly-none` | 71808 | – | 0 | 135275 | 207083 |
| `plain` | 72177 | – | 0 | – | 72177 |
| `basic` | 190172 | – | 0 | – | 190172 |
| `full` | 190172 | – | 15159 | – | 205331 |
| `headless` | – | – | – | – | – |
| `embed` | 198841 | – | 0 | – | 198841 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8921 |
| `static-sheet` | 1169 |
| `upgrade` | 9729 |
| `controls` | 10731 |
| `pane` | 13648 |
| `playground` | 41686 |
| `control` | 1752 |
| `output` | 1306 |
| `item-host` | 592 |
| `view-code` | 1202 |
| `view-table` | 235 |
| `view-tree` | 705 |
| `view-diagnostics` | 770 |
| `view-verdicts` | 334 |
| `view-graph` | 2826 |
| `view-svg` | 817 |
| `view-frame` | 2100 |
| `site-view` | 1084 |
| `remote-notice` | 462 |
| `pane-toolbar` | 474 |
| `items` | 6332 |
| `highlighter` | 17355 |
| `catalogue-check` | 973 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2121 |
| `editor-basic` | 102761 |
| `editor-lsp` | 7802 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1428 |
| `degradations` | 312 |
| `lsp` | 7357 |
| `site-features` | 692 |
| `editor-extensions` | 277 |
| `marks` | 2589 |
| `bands` | 1135 |
| `marks-sheet` | 851 |
| `diff-host` | 334 |
| `editor-markers` | 2773 |
| `diff` | 922 |
| `compare` | 1810 |
| `cells` | 701 |
| `remote` | 913 |
| `autorun` | 792 |
| `input` | 1027 |
| `argv` | 349 |
| `input-fields` | 1067 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 301 |
| `storage-codec` | 1529 |
| `stored` | 862 |
| `share` | 489 |
| `markdown` | 10556 |
| `editor-vim` | 35977 |
| `launch-remote` | 2298 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9420 |
| `highlight` | 30437 |
| `highlight-build` | 48444 |
| `items-api` | 7641 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8669 |
