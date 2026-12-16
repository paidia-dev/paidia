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
| `below-fold` | 12253 | 186448 | 15533 | – | 214234 |
| `upgrade` | 21091 | 179303 | 15533 | – | 215927 |
| `run` | 79519 | – | 0 | – | 79519 |
| `parts` | 81302 | – | 0 | – | 81302 |
| `readonly-none` | 81302 | – | 0 | 134715 | 216017 |
| `plain` | 82776 | – | 0 | – | 82776 |
| `basic` | 198701 | – | 0 | – | 198701 |
| `full` | 198701 | – | 15533 | – | 214234 |
| `headless` | – | – | – | – | – |
| `embed` | 208193 | – | 1787 | – | 209980 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12253 |
| `static-sheet` | 1169 |
| `upgrade` | 8838 |
| `controls` | 14222 |
| `snapshot` | 3828 |
| `pane` | 8864 |
| `playground` | 48024 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8205 |
| `output` | 1353 |
| `item-host` | 711 |
| `view-code` | 1338 |
| `view-table` | 241 |
| `view-tree` | 831 |
| `view-diagnostics` | 772 |
| `view-verdicts` | 492 |
| `view-graph` | 3196 |
| `view-svg` | 924 |
| `view-frame` | 2362 |
| `site-view` | 763 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2220 |
| `items` | 6671 |
| `highlighter` | 17445 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17872 |
| `editor-keys` | 897 |
| `editor-plain` | 2360 |
| `editor-basic` | 100956 |
| `editor-lsp` | 7738 |
| `lsp-editor` | 462 |
| `editor-capable` | 968 |
| `editor-refactor` | 1431 |
| `degradations` | 228 |
| `lsp` | 7333 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2641 |
| `bands` | 1146 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 884 |
| `editor-markers` | 2710 |
| `diff` | 958 |
| `compare` | 1832 |
| `cells` | 617 |
| `remote` | 564 |
| `autorun` | 248 |
| `input` | 1145 |
| `argv` | 388 |
| `input-fields` | 980 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 338 |
| `storage-codec` | 1529 |
| `stored` | 828 |
| `share` | 472 |
| `markdown` | 10556 |
| `editor-vim` | 35973 |
| `launch-remote` | 2308 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14421 |
| `index` | 14943 |
| `highlight` | 32280 |
| `highlight-build` | 50361 |
| `items-api` | 6406 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9492 |
