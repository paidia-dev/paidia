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
| `below-fold` | 8712 | 179451 | 14819 | – | 202982 |
| `upgrade` | 18258 | 171510 | 14819 | – | 204587 |
| `run` | 68102 | – | 0 | – | 68102 |
| `parts` | 69850 | – | 0 | – | 69850 |
| `readonly-none` | 69850 | – | 0 | 134880 | 204730 |
| `plain` | 70226 | – | 0 | – | 70226 |
| `basic` | 188163 | – | 0 | – | 188163 |
| `full` | 188163 | – | 14819 | – | 202982 |
| `headless` | – | – | – | – | – |
| `embed` | 196858 | – | 0 | – | 196858 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8712 |
| `static-sheet` | 1169 |
| `upgrade` | 9546 |
| `controls` | 10343 |
| `pane` | 13568 |
| `playground` | 40182 |
| `control` | 1748 |
| `output` | 1301 |
| `item-host` | 592 |
| `view-code` | 1207 |
| `view-table` | 228 |
| `view-tree` | 708 |
| `view-diagnostics` | 771 |
| `view-verdicts` | 330 |
| `view-graph` | 2827 |
| `view-svg` | 817 |
| `view-frame` | 2089 |
| `site-view` | 1084 |
| `remote-notice` | 456 |
| `pane-toolbar` | 477 |
| `items` | 6212 |
| `highlighter` | 17270 |
| `catalogue-check` | 840 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2124 |
| `editor-basic` | 102791 |
| `editor-lsp` | 7804 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1426 |
| `degradations` | 314 |
| `lsp` | 7015 |
| `site-features` | 691 |
| `editor-extensions` | 277 |
| `marks` | 2593 |
| `bands` | 1137 |
| `marks-sheet` | 853 |
| `diff-host` | 334 |
| `editor-markers` | 2774 |
| `diff` | 923 |
| `compare` | 1804 |
| `cells` | 698 |
| `remote` | 917 |
| `autorun` | 795 |
| `input` | 1031 |
| `argv` | 346 |
| `input-fields` | 1066 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 291 |
| `storage-codec` | 1529 |
| `stored` | 863 |
| `share` | 494 |
| `markdown` | 10556 |
| `editor-vim` | 35967 |
| `launch-remote` | 2272 |
| `sandbox-network` | 475 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9203 |
| `highlight` | 29939 |
| `highlight-build` | 47947 |
| `items-api` | 7569 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8695 |
