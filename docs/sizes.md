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
| `below-fold` | 11987 | 193317 | 15424 | – | 220728 |
| `upgrade` | 20954 | 186056 | 15424 | – | 222434 |
| `run` | 81750 | – | 0 | – | 81750 |
| `parts` | 83786 | – | 0 | – | 83786 |
| `readonly-none` | 83786 | – | 0 | 138978 | 222764 |
| `plain` | 85549 | – | 0 | – | 85549 |
| `basic` | 205304 | – | 0 | – | 205304 |
| `full` | 205304 | – | 15424 | – | 220728 |
| `headless` | – | – | – | – | – |
| `embed` | 215688 | – | 1836 | – | 217524 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11987 |
| `static-sheet` | 1169 |
| `upgrade` | 8967 |
| `controls` | 15000 |
| `snapshot` | 3126 |
| `pane` | 9697 |
| `playground` | 52717 |
| `html` | 1836 |
| `diagnose` | 553 |
| `control` | 8740 |
| `output` | 1578 |
| `item-host` | 707 |
| `view-code` | 1339 |
| `view-table` | 237 |
| `view-tree` | 844 |
| `view-diagnostics` | 783 |
| `view-verdicts` | 489 |
| `view-graph` | 3206 |
| `view-svg` | 924 |
| `view-frame` | 2359 |
| `site-view` | 715 |
| `remote-notice` | 791 |
| `pane-toolbar` | 2390 |
| `items` | 9934 |
| `highlighter` | 20779 |
| `catalogue-check` | 868 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1441 |
| `editor-plain` | 2358 |
| `editor-basic` | 102170 |
| `editor-lsp` | 7699 |
| `lsp-editor` | 412 |
| `editor-capable` | 963 |
| `editor-refactor` | 1431 |
| `degradations` | 225 |
| `lsp` | 7313 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2639 |
| `bands` | 1148 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 820 |
| `editor-markers` | 2710 |
| `diff` | 1493 |
| `compare` | 1830 |
| `cells` | 741 |
| `remote` | 563 |
| `autorun` | 269 |
| `input` | 1112 |
| `argv` | 385 |
| `input-live` | 806 |
| `input-line` | 1089 |
| `input-fields` | 1040 |
| `control-copy` | 1246 |
| `control-download` | 1556 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 316 |
| `storage-codec` | 1597 |
| `stored` | 862 |
| `share` | 489 |
| `session` | 1433 |
| `session-chip` | 503 |
| `markdown` | 16478 |
| `editor-vim` | 35922 |
| `launch-remote` | 2305 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12743 |
| `highlight` | 35700 |
| `highlight-build` | 53755 |
| `items-api` | 6905 |
| `highlight-sheet` | 3529 |
| `loader` | 1736 |
| `embed` | 10384 |
