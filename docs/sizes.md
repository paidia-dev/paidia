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
| `below-fold` | 11262 | 181080 | 15296 | – | 207638 |
| `upgrade` | 19853 | 174124 | 15296 | – | 209273 |
| `run` | 72623 | – | 0 | – | 72623 |
| `parts` | 74394 | – | 0 | – | 74394 |
| `readonly-none` | 74394 | – | 0 | 135015 | 209409 |
| `plain` | 74785 | – | 0 | – | 74785 |
| `basic` | 192342 | – | 0 | – | 192342 |
| `full` | 192342 | – | 15296 | – | 207638 |
| `headless` | – | – | – | – | – |
| `embed` | 201606 | – | 1749 | – | 203355 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11262 |
| `static-sheet` | 1169 |
| `upgrade` | 8591 |
| `controls` | 12913 |
| `snapshot` | 3828 |
| `pane` | 8073 |
| `playground` | 43864 |
| `html` | 1749 |
| `diagnose` | 552 |
| `control` | 8308 |
| `output` | 1350 |
| `item-host` | 593 |
| `view-code` | 1329 |
| `view-table` | 235 |
| `view-tree` | 706 |
| `view-diagnostics` | 768 |
| `view-verdicts` | 334 |
| `view-graph` | 2827 |
| `view-svg` | 886 |
| `view-frame` | 2265 |
| `site-view` | 1093 |
| `remote-notice` | 458 |
| `pane-toolbar` | 1999 |
| `items` | 6461 |
| `highlighter` | 17430 |
| `catalogue-check` | 861 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2162 |
| `editor-basic` | 102405 |
| `editor-lsp` | 7834 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1430 |
| `degradations` | 320 |
| `lsp` | 7462 |
| `site-features` | 377 |
| `editor-extensions` | 277 |
| `marks` | 2594 |
| `bands` | 1138 |
| `marks-sheet` | 855 |
| `diff-host` | 334 |
| `editor-markers` | 4374 |
| `diff` | 950 |
| `compare` | 1806 |
| `cells` | 704 |
| `remote` | 919 |
| `autorun` | 335 |
| `input` | 1144 |
| `argv` | 382 |
| `input-fields` | 1068 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 301 |
| `storage-codec` | 1529 |
| `stored` | 863 |
| `share` | 489 |
| `markdown` | 10556 |
| `editor-vim` | 35966 |
| `launch-remote` | 2296 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11588 |
| `highlight` | 31734 |
| `highlight-build` | 49815 |
| `items-api` | 6385 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 9264 |
