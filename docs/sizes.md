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
| `below-fold` | 12037 | 194400 | 15402 | – | 221839 |
| `upgrade` | 21006 | 187136 | 15402 | – | 223544 |
| `run` | 82992 | – | 0 | – | 82992 |
| `parts` | 85030 | – | 0 | – | 85030 |
| `readonly-none` | 85030 | – | 0 | 138847 | 223877 |
| `plain` | 86793 | – | 0 | – | 86793 |
| `basic` | 206437 | – | 0 | – | 206437 |
| `full` | 206437 | – | 15402 | – | 221839 |
| `headless` | – | – | – | – | – |
| `embed` | 216892 | – | 1836 | – | 218728 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12037 |
| `static-sheet` | 1169 |
| `upgrade` | 8969 |
| `controls` | 15038 |
| `snapshot` | 3139 |
| `pane` | 9729 |
| `playground` | 53886 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8765 |
| `output` | 1586 |
| `item-host` | 712 |
| `view-code` | 1338 |
| `view-table` | 241 |
| `view-tree` | 943 |
| `view-diagnostics` | 776 |
| `view-verdicts` | 484 |
| `view-graph` | 3340 |
| `view-svg` | 924 |
| `view-frame` | 2468 |
| `site-view` | 722 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2362 |
| `items` | 9967 |
| `highlighter` | 20827 |
| `catalogue-check` | 870 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1442 |
| `editor-plain` | 2359 |
| `editor-basic` | 102012 |
| `editor-lsp` | 7691 |
| `lsp-editor` | 407 |
| `editor-capable` | 965 |
| `editor-refactor` | 1431 |
| `degradations` | 226 |
| `lsp` | 7304 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2637 |
| `bands` | 1146 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `marks-editor` | 813 |
| `editor-markers` | 2714 |
| `diff` | 1490 |
| `compare` | 1833 |
| `cells` | 740 |
| `remote` | 567 |
| `autorun` | 258 |
| `input` | 1115 |
| `argv` | 388 |
| `input-live` | 808 |
| `input-line` | 1092 |
| `input-fields` | 1040 |
| `control-copy` | 1226 |
| `control-download` | 1532 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 323 |
| `storage-codec` | 1597 |
| `stored` | 864 |
| `share` | 487 |
| `session` | 1441 |
| `session-chip` | 500 |
| `markdown` | 16478 |
| `editor-vim` | 35945 |
| `launch-remote` | 2412 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12790 |
| `highlight` | 35798 |
| `highlight-build` | 53855 |
| `items-api` | 6923 |
| `highlight-sheet` | 3529 |
| `loader` | 1736 |
| `embed` | 10455 |
