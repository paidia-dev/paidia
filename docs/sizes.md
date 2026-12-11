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
| `below-fold` | 11552 | 181843 | 15369 | – | 208764 |
| `upgrade` | 20140 | 174890 | 15369 | – | 210399 |
| `run` | 73611 | – | 0 | – | 73611 |
| `parts` | 75382 | – | 0 | – | 75382 |
| `readonly-none` | 75382 | – | 0 | 135153 | 210535 |
| `plain` | 75767 | – | 0 | – | 75767 |
| `basic` | 193395 | – | 0 | – | 193395 |
| `full` | 193395 | – | 15369 | – | 208764 |
| `headless` | – | – | – | – | – |
| `embed` | 202666 | – | 1749 | – | 204415 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11552 |
| `static-sheet` | 1169 |
| `upgrade` | 8588 |
| `controls` | 13129 |
| `snapshot` | 3836 |
| `pane` | 8064 |
| `playground` | 44563 |
| `html` | 1749 |
| `diagnose` | 561 |
| `control` | 8300 |
| `output` | 1355 |
| `item-host` | 593 |
| `view-code` | 1329 |
| `view-table` | 237 |
| `view-tree` | 708 |
| `view-diagnostics` | 771 |
| `view-verdicts` | 337 |
| `view-graph` | 2822 |
| `view-svg` | 887 |
| `view-frame` | 2272 |
| `site-view` | 1090 |
| `remote-notice` | 459 |
| `pane-toolbar` | 2008 |
| `items` | 6459 |
| `highlighter` | 17467 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2156 |
| `editor-basic` | 102433 |
| `editor-lsp` | 7811 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1428 |
| `degradations` | 315 |
| `lsp` | 7558 |
| `site-features` | 378 |
| `editor-extensions` | 277 |
| `marks` | 2593 |
| `bands` | 1148 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `editor-markers` | 4373 |
| `diff` | 951 |
| `compare` | 1829 |
| `cells` | 696 |
| `remote` | 929 |
| `autorun` | 333 |
| `input` | 1138 |
| `argv` | 381 |
| `input-fields` | 1077 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 297 |
| `storage-codec` | 1529 |
| `stored` | 865 |
| `share` | 490 |
| `markdown` | 10556 |
| `editor-vim` | 35938 |
| `launch-remote` | 2299 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11822 |
| `highlight` | 31969 |
| `highlight-build` | 50048 |
| `items-api` | 6396 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 9271 |
