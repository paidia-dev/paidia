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
| `below-fold` | 11537 | 181149 | 15299 | – | 207985 |
| `upgrade` | 20125 | 174196 | 15299 | – | 209620 |
| `run` | 72929 | – | 0 | – | 72929 |
| `parts` | 74705 | – | 0 | – | 74705 |
| `readonly-none` | 74705 | – | 0 | 135056 | 209761 |
| `plain` | 75087 | – | 0 | – | 75087 |
| `basic` | 192686 | – | 0 | – | 192686 |
| `full` | 192686 | – | 15299 | – | 207985 |
| `headless` | – | – | – | – | – |
| `embed` | 201953 | – | 1749 | – | 203702 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11537 |
| `static-sheet` | 1169 |
| `upgrade` | 8588 |
| `controls` | 13129 |
| `snapshot` | 3836 |
| `pane` | 8098 |
| `playground` | 43862 |
| `html` | 1749 |
| `diagnose` | 561 |
| `control` | 8342 |
| `output` | 1353 |
| `item-host` | 594 |
| `view-code` | 1333 |
| `view-table` | 242 |
| `view-tree` | 701 |
| `view-diagnostics` | 772 |
| `view-verdicts` | 340 |
| `view-graph` | 2820 |
| `view-svg` | 887 |
| `view-frame` | 2267 |
| `site-view` | 1089 |
| `remote-notice` | 461 |
| `pane-toolbar` | 2013 |
| `items` | 6457 |
| `highlighter` | 17467 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2158 |
| `editor-basic` | 102406 |
| `editor-lsp` | 7829 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1429 |
| `degradations` | 315 |
| `lsp` | 7470 |
| `site-features` | 378 |
| `editor-extensions` | 277 |
| `marks` | 2599 |
| `bands` | 1140 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `editor-markers` | 4377 |
| `diff` | 953 |
| `compare` | 1823 |
| `cells` | 697 |
| `remote` | 927 |
| `autorun` | 334 |
| `input` | 1140 |
| `argv` | 381 |
| `input-fields` | 1070 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 300 |
| `storage-codec` | 1529 |
| `stored` | 866 |
| `share` | 490 |
| `markdown` | 10556 |
| `editor-vim` | 35897 |
| `launch-remote` | 2283 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11825 |
| `highlight` | 31969 |
| `highlight-build` | 50048 |
| `items-api` | 6396 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 9267 |
