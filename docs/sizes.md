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
| `below-fold` | 8698 | 178314 | 14830 | – | 201842 |
| `upgrade` | 18247 | 170370 | 14830 | – | 203447 |
| `run` | 66959 | – | 0 | – | 66959 |
| `parts` | 68714 | – | 0 | – | 68714 |
| `readonly-none` | 68714 | – | 0 | 134883 | 203597 |
| `plain` | 69080 | – | 0 | – | 69080 |
| `basic` | 187012 | – | 0 | – | 187012 |
| `full` | 187012 | – | 14830 | – | 201842 |
| `headless` | – | – | – | – | – |
| `embed` | 195689 | – | 0 | – | 195689 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8698 |
| `static-sheet` | 1169 |
| `upgrade` | 9549 |
| `controls` | 10321 |
| `pane` | 13555 |
| `playground` | 39092 |
| `control` | 1755 |
| `output` | 1305 |
| `item-host` | 593 |
| `view-code` | 1204 |
| `view-table` | 232 |
| `view-tree` | 710 |
| `view-diagnostics` | 772 |
| `view-verdicts` | 333 |
| `view-graph` | 2828 |
| `view-svg` | 819 |
| `view-frame` | 2089 |
| `site-view` | 1087 |
| `remote-notice` | 455 |
| `pane-toolbar` | 479 |
| `items` | 6221 |
| `highlighter` | 17270 |
| `catalogue-check` | 836 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2121 |
| `editor-basic` | 102783 |
| `editor-lsp` | 7814 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1424 |
| `degradations` | 308 |
| `lsp` | 7016 |
| `site-features` | 688 |
| `editor-extensions` | 277 |
| `marks` | 2579 |
| `bands` | 1139 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `editor-markers` | 2773 |
| `diff` | 919 |
| `compare` | 1813 |
| `cells` | 697 |
| `remote` | 953 |
| `autorun` | 788 |
| `input` | 1024 |
| `argv` | 337 |
| `input-fields` | 1074 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 291 |
| `storage-codec` | 1529 |
| `stored` | 863 |
| `share` | 485 |
| `markdown` | 10556 |
| `editor-vim` | 35958 |
| `launch-remote` | 2275 |
| `sandbox-network` | 475 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9217 |
| `highlight` | 29920 |
| `highlight-build` | 47928 |
| `items-api` | 7569 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8677 |
