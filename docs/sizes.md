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
| `below-fold` | 12024 | 185656 | 15471 | – | 213151 |
| `upgrade` | 20868 | 178502 | 15471 | – | 214841 |
| `run` | 78585 | – | 0 | – | 78585 |
| `parts` | 80633 | – | 0 | – | 80633 |
| `readonly-none` | 80633 | – | 0 | 134566 | 215199 |
| `plain` | 81836 | – | 0 | – | 81836 |
| `basic` | 197680 | – | 0 | – | 197680 |
| `full` | 197680 | – | 15471 | – | 213151 |
| `headless` | – | – | – | – | – |
| `embed` | 207274 | – | 1787 | – | 209061 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12024 |
| `static-sheet` | 1169 |
| `upgrade` | 8844 |
| `controls` | 14222 |
| `snapshot` | 3828 |
| `pane` | 8847 |
| `playground` | 47336 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8455 |
| `output` | 1580 |
| `item-host` | 711 |
| `view-code` | 1338 |
| `view-table` | 245 |
| `view-tree` | 830 |
| `view-diagnostics` | 773 |
| `view-verdicts` | 494 |
| `view-graph` | 3196 |
| `view-svg` | 926 |
| `view-frame` | 2356 |
| `site-view` | 770 |
| `remote-notice` | 792 |
| `pane-toolbar` | 2216 |
| `items` | 6924 |
| `highlighter` | 17445 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17872 |
| `editor-keys` | 897 |
| `editor-plain` | 2354 |
| `editor-basic` | 100869 |
| `editor-lsp` | 7701 |
| `lsp-editor` | 461 |
| `editor-capable` | 965 |
| `editor-refactor` | 1429 |
| `degradations` | 228 |
| `lsp` | 7309 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2641 |
| `bands` | 1143 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `marks-editor` | 867 |
| `editor-markers` | 2709 |
| `diff` | 957 |
| `compare` | 1825 |
| `cells` | 631 |
| `remote` | 567 |
| `autorun` | 247 |
| `input` | 1139 |
| `argv` | 388 |
| `input-fields` | 990 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 315 |
| `storage-codec` | 1529 |
| `stored` | 832 |
| `share` | 480 |
| `markdown` | 10556 |
| `editor-vim` | 35941 |
| `launch-remote` | 2295 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14421 |
| `index` | 14719 |
| `highlight` | 32288 |
| `highlight-build` | 50369 |
| `items-api` | 6406 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9594 |
