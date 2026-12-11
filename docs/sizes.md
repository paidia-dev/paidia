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
| `below-fold` | 8902 | 183997 | 15083 | – | 207982 |
| `upgrade` | 18705 | 175812 | 15083 | – | 209600 |
| `run` | 73201 | – | 0 | – | 73201 |
| `parts` | 74973 | – | 0 | – | 74973 |
| `readonly-none` | 74973 | – | 0 | 134781 | 209754 |
| `plain` | 75350 | – | 0 | – | 75350 |
| `basic` | 192899 | – | 0 | – | 192899 |
| `full` | 192899 | – | 15083 | – | 207982 |
| `headless` | – | – | – | – | – |
| `embed` | 202025 | – | 0 | – | 202025 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8902 |
| `static-sheet` | 1169 |
| `upgrade` | 9803 |
| `controls` | 10532 |
| `snapshot` | 5149 |
| `pane` | 8096 |
| `playground` | 45458 |
| `control` | 8326 |
| `output` | 1301 |
| `item-host` | 596 |
| `view-code` | 1283 |
| `view-table` | 236 |
| `view-tree` | 714 |
| `view-diagnostics` | 777 |
| `view-verdicts` | 335 |
| `view-graph` | 2827 |
| `view-svg` | 886 |
| `view-frame` | 2174 |
| `site-view` | 1092 |
| `remote-notice` | 459 |
| `pane-toolbar` | 2043 |
| `items` | 6318 |
| `highlighter` | 17424 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2149 |
| `editor-basic` | 102390 |
| `editor-lsp` | 7810 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1427 |
| `degradations` | 313 |
| `lsp` | 7273 |
| `site-features` | 698 |
| `editor-extensions` | 277 |
| `marks` | 2595 |
| `bands` | 1148 |
| `marks-sheet` | 861 |
| `diff-host` | 334 |
| `editor-markers` | 4374 |
| `diff` | 955 |
| `compare` | 1817 |
| `cells` | 696 |
| `remote` | 920 |
| `autorun` | 336 |
| `input` | 1154 |
| `argv` | 381 |
| `input-fields` | 1070 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 298 |
| `storage-codec` | 1529 |
| `stored` | 859 |
| `share` | 488 |
| `markdown` | 10556 |
| `editor-vim` | 35975 |
| `launch-remote` | 2303 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9433 |
| `highlight` | 30544 |
| `highlight-build` | 48556 |
| `items-api` | 7686 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 9126 |
