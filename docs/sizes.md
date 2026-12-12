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
| `below-fold` | 11787 | 182878 | 15446 | – | 210111 |
| `upgrade` | 20569 | 175732 | 15446 | – | 211747 |
| `run` | 74847 | – | 0 | – | 74847 |
| `parts` | 76622 | – | 0 | – | 76622 |
| `readonly-none` | 76622 | – | 0 | 135264 | 211886 |
| `plain` | 77003 | – | 0 | – | 77003 |
| `basic` | 194665 | – | 0 | – | 194665 |
| `full` | 194665 | – | 15446 | – | 210111 |
| `headless` | – | – | – | – | – |
| `embed` | 204042 | – | 1787 | – | 205829 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11787 |
| `static-sheet` | 1169 |
| `upgrade` | 8782 |
| `controls` | 13277 |
| `snapshot` | 3828 |
| `pane` | 8133 |
| `playground` | 45501 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8307 |
| `output` | 1354 |
| `item-host` | 592 |
| `view-code` | 1333 |
| `view-table` | 237 |
| `view-tree` | 719 |
| `view-diagnostics` | 780 |
| `view-verdicts` | 341 |
| `view-graph` | 2830 |
| `view-svg` | 887 |
| `view-frame` | 2282 |
| `site-view` | 1097 |
| `remote-notice` | 460 |
| `pane-toolbar` | 1998 |
| `items` | 6658 |
| `highlighter` | 17463 |
| `catalogue-check` | 862 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2156 |
| `editor-basic` | 102471 |
| `editor-lsp` | 7818 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1430 |
| `degradations` | 316 |
| `lsp` | 7628 |
| `site-features` | 376 |
| `editor-extensions` | 277 |
| `marks` | 2595 |
| `bands` | 1150 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `editor-markers` | 4374 |
| `diff` | 952 |
| `compare` | 1820 |
| `cells` | 696 |
| `remote` | 946 |
| `autorun` | 342 |
| `input` | 1131 |
| `argv` | 382 |
| `input-fields` | 1076 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 296 |
| `storage-codec` | 1529 |
| `stored` | 865 |
| `share` | 492 |
| `markdown` | 10556 |
| `editor-vim` | 35912 |
| `launch-remote` | 2308 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11990 |
| `highlight` | 32298 |
| `highlight-build` | 50378 |
| `items-api` | 6389 |
| `highlight-sheet` | 3681 |
| `loader` | 1636 |
| `embed` | 9377 |
