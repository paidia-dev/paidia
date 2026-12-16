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
| `below-fold` | 11878 | 185906 | 15518 | – | 213302 |
| `upgrade` | 20691 | 178798 | 15518 | – | 215007 |
| `run` | 78574 | – | 0 | – | 78574 |
| `parts` | 80624 | – | 0 | – | 80624 |
| `readonly-none` | 80624 | – | 0 | 134728 | 215352 |
| `plain` | 81824 | – | 0 | – | 81824 |
| `basic` | 197784 | – | 0 | – | 197784 |
| `full` | 197784 | – | 15518 | – | 213302 |
| `headless` | – | – | – | – | – |
| `embed` | 207501 | – | 1787 | – | 209288 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11878 |
| `static-sheet` | 1169 |
| `upgrade` | 8813 |
| `controls` | 14199 |
| `snapshot` | 3948 |
| `pane` | 8889 |
| `playground` | 47183 |
| `html` | 1787 |
| `diagnose` | 556 |
| `control` | 8456 |
| `output` | 1599 |
| `item-host` | 705 |
| `view-code` | 1368 |
| `view-table` | 239 |
| `view-tree` | 835 |
| `view-diagnostics` | 778 |
| `view-verdicts` | 489 |
| `view-graph` | 3202 |
| `view-svg` | 925 |
| `view-frame` | 2357 |
| `site-view` | 710 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2212 |
| `items` | 6782 |
| `highlighter` | 17462 |
| `catalogue-check` | 868 |
| `highlight-translate` | 17872 |
| `editor-keys` | 896 |
| `editor-plain` | 2354 |
| `editor-basic` | 100968 |
| `editor-lsp` | 7730 |
| `lsp-editor` | 472 |
| `editor-capable` | 961 |
| `editor-refactor` | 1427 |
| `degradations` | 228 |
| `lsp` | 7316 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2641 |
| `bands` | 1147 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `marks-editor` | 881 |
| `editor-markers` | 2713 |
| `diff` | 965 |
| `compare` | 1830 |
| `cells` | 630 |
| `remote` | 570 |
| `autorun` | 253 |
| `input` | 1144 |
| `argv` | 387 |
| `input-fields` | 985 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 339 |
| `storage-codec` | 1529 |
| `stored` | 828 |
| `share` | 471 |
| `markdown` | 10556 |
| `editor-vim` | 35924 |
| `launch-remote` | 2300 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14421 |
| `index` | 12629 |
| `highlight` | 32125 |
| `highlight-build` | 50221 |
| `items-api` | 6539 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9717 |
