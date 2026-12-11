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
| `below-fold` | 8685 | 178343 | 14782 | – | 201810 |
| `upgrade` | 18234 | 170399 | 14782 | – | 203415 |
| `run` | 66963 | – | 0 | – | 66963 |
| `parts` | 68718 | – | 0 | – | 68718 |
| `readonly-none` | 68718 | – | 0 | 134847 | 203565 |
| `plain` | 69081 | – | 0 | – | 69081 |
| `basic` | 187028 | – | 0 | – | 187028 |
| `full` | 187028 | – | 14782 | – | 201810 |
| `headless` | – | – | – | – | – |
| `embed` | 195716 | – | 0 | – | 195716 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 8685 |
| `static-sheet` | 1169 |
| `upgrade` | 9549 |
| `controls` | 10321 |
| `pane` | 13555 |
| `playground` | 39109 |
| `control` | 1755 |
| `output` | 1298 |
| `item-host` | 587 |
| `view-code` | 1206 |
| `view-table` | 234 |
| `view-tree` | 709 |
| `view-diagnostics` | 770 |
| `view-verdicts` | 336 |
| `view-graph` | 2821 |
| `view-svg` | 821 |
| `view-frame` | 2092 |
| `site-view` | 1084 |
| `remote-notice` | 468 |
| `pane-toolbar` | 476 |
| `items` | 6220 |
| `highlighter` | 17270 |
| `catalogue-check` | 836 |
| `highlight-translate` | 17869 |
| `editor-plain` | 2118 |
| `editor-basic` | 102795 |
| `editor-lsp` | 7769 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1426 |
| `degradations` | 313 |
| `lsp` | 7013 |
| `site-features` | 688 |
| `editor-extensions` | 277 |
| `marks` | 2591 |
| `bands` | 1140 |
| `marks-sheet` | 853 |
| `diff-host` | 334 |
| `editor-markers` | 2774 |
| `diff` | 923 |
| `compare` | 1808 |
| `cells` | 699 |
| `remote` | 959 |
| `autorun` | 792 |
| `input` | 1029 |
| `argv` | 343 |
| `input-fields` | 1073 |
| `control-copy` | 245 |
| `control-download` | 1442 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 291 |
| `storage-codec` | 1529 |
| `stored` | 863 |
| `share` | 490 |
| `markdown` | 10556 |
| `editor-vim` | 35954 |
| `launch-remote` | 2277 |
| `sandbox-network` | 475 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 479 |
| `dagre` | 14217 |
| `index` | 9215 |
| `highlight` | 29920 |
| `highlight-build` | 47928 |
| `items-api` | 7569 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 8688 |
