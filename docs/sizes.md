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
| `below-fold` | 11916 | 191960 | 15415 | – | 219291 |
| `upgrade` | 20876 | 184706 | 15415 | – | 220997 |
| `run` | 80392 | – | 0 | – | 80392 |
| `parts` | 82428 | – | 0 | – | 82428 |
| `readonly-none` | 82428 | – | 0 | 138899 | 221327 |
| `plain` | 84188 | – | 0 | – | 84188 |
| `basic` | 203876 | – | 0 | – | 203876 |
| `full` | 203876 | – | 15415 | – | 219291 |
| `headless` | – | – | – | – | – |
| `embed` | 214002 | – | 1836 | – | 215838 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11916 |
| `static-sheet` | 1169 |
| `upgrade` | 8960 |
| `controls` | 14502 |
| `snapshot` | 4086 |
| `pane` | 9089 |
| `playground` | 48379 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8568 |
| `output` | 1604 |
| `item-host` | 710 |
| `view-code` | 1388 |
| `view-table` | 238 |
| `view-tree` | 837 |
| `view-diagnostics` | 773 |
| `view-verdicts` | 481 |
| `view-graph` | 3202 |
| `view-svg` | 923 |
| `view-frame` | 2358 |
| `site-view` | 712 |
| `remote-notice` | 790 |
| `pane-toolbar` | 2214 |
| `items` | 6789 |
| `highlighter` | 20815 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1441 |
| `editor-plain` | 2355 |
| `editor-basic` | 102064 |
| `editor-lsp` | 7688 |
| `lsp-editor` | 414 |
| `editor-capable` | 968 |
| `editor-refactor` | 1427 |
| `degradations` | 227 |
| `lsp` | 7313 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2635 |
| `bands` | 1140 |
| `marks-sheet` | 855 |
| `diff-host` | 334 |
| `marks-editor` | 814 |
| `editor-markers` | 2711 |
| `diff` | 915 |
| `compare` | 1827 |
| `cells` | 738 |
| `remote` | 568 |
| `autorun` | 261 |
| `input` | 1081 |
| `argv` | 387 |
| `input-live` | 806 |
| `input-line` | 886 |
| `input-fields` | 1039 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 338 |
| `storage-codec` | 1578 |
| `stored` | 865 |
| `share` | 476 |
| `session` | 1434 |
| `session-chip` | 498 |
| `markdown` | 16478 |
| `editor-vim` | 35918 |
| `launch-remote` | 2299 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12663 |
| `highlight` | 35661 |
| `highlight-build` | 53719 |
| `items-api` | 6672 |
| `highlight-sheet` | 3495 |
| `loader` | 1636 |
| `embed` | 10126 |
