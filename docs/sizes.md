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
| `below-fold` | 11803 | 186423 | 15329 | – | 213555 |
| `upgrade` | 21113 | 179278 | 15329 | – | 215720 |
| `run` | 78696 | – | 0 | – | 78696 |
| `parts` | 80476 | – | 0 | – | 80476 |
| `readonly-none` | 80476 | – | 0 | 134859 | 215335 |
| `plain` | 81973 | – | 0 | – | 81973 |
| `basic` | 198226 | – | 0 | – | 198226 |
| `full` | 198226 | – | 15329 | – | 213555 |
| `headless` | – | – | – | – | – |
| `embed` | 207658 | – | 1787 | – | 209445 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11803 |
| `static-sheet` | 1169 |
| `upgrade` | 9310 |
| `controls` | 14222 |
| `snapshot` | 3828 |
| `pane` | 8903 |
| `playground` | 47612 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8251 |
| `output` | 1359 |
| `item-host` | 715 |
| `view-code` | 1336 |
| `view-table` | 236 |
| `view-tree` | 832 |
| `view-diagnostics` | 774 |
| `view-verdicts` | 494 |
| `view-graph` | 3191 |
| `view-svg` | 922 |
| `view-frame` | 2356 |
| `site-view` | 761 |
| `remote-notice` | 792 |
| `pane-toolbar` | 2212 |
| `items` | 6654 |
| `highlighter` | 17445 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17872 |
| `editor-keys` | 897 |
| `editor-plain` | 2380 |
| `editor-basic` | 101304 |
| `editor-lsp` | 7709 |
| `editor-capable` | 969 |
| `editor-refactor` | 1432 |
| `degradations` | 326 |
| `lsp` | 7620 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2599 |
| `bands` | 1136 |
| `marks-sheet` | 853 |
| `diff-host` | 334 |
| `editor-markers` | 4306 |
| `diff` | 959 |
| `compare` | 1818 |
| `cells` | 716 |
| `remote` | 941 |
| `autorun` | 321 |
| `input` | 1155 |
| `argv` | 370 |
| `input-fields` | 976 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 280 |
| `storage-codec` | 1529 |
| `stored` | 829 |
| `share` | 470 |
| `markdown` | 10556 |
| `editor-vim` | 35918 |
| `launch-remote` | 2308 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14421 |
| `index` | 14503 |
| `highlight` | 32280 |
| `highlight-build` | 50361 |
| `items-api` | 6406 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9432 |
