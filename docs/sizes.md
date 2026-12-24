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
| `below-fold` | 16171 | 213949 | 33997 | – | 264117 |
| `upgrade` | 28298 | 203536 | 33997 | – | 265831 |
| `run` | 102772 | – | 17106 | – | 119878 |
| `parts` | 104924 | – | 17106 | – | 122030 |
| `readonly-none` | 104924 | – | 17106 | 144239 | 266269 |
| `plain` | 108050 | – | 17106 | – | 125156 |
| `basic` | 230120 | – | 17106 | – | 247226 |
| `full` | 230120 | – | 33997 | 0 | 264117 |
| `headless` | – | – | – | – | – |
| `embed` | 247055 | – | 19454 | – | 266509 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16171 |
| `static-sheet` | 3226 |
| `upgrade` | 12127 |
| `controls` | 19849 |
| `snapshot` | 5258 |
| `pane` | 13426 |
| `playground` | 63010 |
| `html` | 2148 |
| `diagnose` | 658 |
| `control` | 12510 |
| `tabs` | 2071 |
| `output` | 3772 |
| `item-host` | 915 |
| `view-code` | 1657 |
| `view-rare` | 2552 |
| `view-formula` | 2298 |
| `view-trace` | 1381 |
| `view-long-table` | 1283 |
| `view-tags` | 2167 |
| `view-goals` | 743 |
| `view-diagnostics` | 1408 |
| `view-graph` | 4607 |
| `view-svg` | 1960 |
| `view-image` | 1470 |
| `view-file` | 1380 |
| `view-frame` | 8561 |
| `view-canvas` | 1614 |
| `site-view` | 744 |
| `remote-notice` | 912 |
| `arranged` | 2238 |
| `parts` | 967 |
| `pane-toolbar` | 4210 |
| `items` | 13077 |
| `highlighter` | 20695 |
| `catalogue-check` | 854 |
| `titles` | 1339 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1476 |
| `editor-plain` | 3802 |
| `editor-lines` | 757 |
| `editor-basic` | 106013 |
| `editor-problems` | 1638 |
| `editor-search` | 5663 |
| `code-link` | 397 |
| `editor-lsp` | 7094 |
| `lsp-editor` | 370 |
| `editor-capable` | 961 |
| `editor-refactor` | 1422 |
| `editor-pointer` | 560 |
| `editor-library` | 892 |
| `degradations` | 224 |
| `lsp` | 9551 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3058 |
| `bands` | 1388 |
| `marks-sheet` | 1099 |
| `diff-host` | 334 |
| `marks-lines` | 1664 |
| `marks-editor` | 846 |
| `notes` | 3382 |
| `notes-editor` | 1780 |
| `notes-button` | 4214 |
| `checks` | 373 |
| `hints` | 669 |
| `files-region` | 906 |
| `editor-markers` | 2890 |
| `diff` | 1884 |
| `compare` | 2129 |
| `follow` | 510 |
| `follow-editor` | 113 |
| `cells` | 746 |
| `remote` | 567 |
| `autorun` | 282 |
| `preload` | 754 |
| `input` | 1166 |
| `argv` | 184 |
| `canvas` | 630 |
| `input-live` | 837 |
| `steps` | 3406 |
| `stepper` | 1104 |
| `stepper-lines` | 677 |
| `input-line` | 1191 |
| `hints-region` | 2401 |
| `input-fields` | 1132 |
| `control-copy` | 2016 |
| `control-download` | 3025 |
| `control-share` | 450 |
| `control-check` | 311 |
| `control-exercise` | 240 |
| `control-expand` | 239 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 177 |
| `examples` | 349 |
| `storage-codec` | 1603 |
| `stored` | 1526 |
| `share` | 500 |
| `session` | 1815 |
| `session-chip` | 696 |
| `full-window` | 1737 |
| `markdown` | 16455 |
| `editor-vim` | 38668 |
| `engine` | 17106 |
| `ahead` | 1655 |
| `launch-remote` | 2466 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1596 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 16918 |
| `highlight` | 41226 |
| `highlight-build` | 59208 |
| `items-api` | 11227 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15661 |
| `embed-frame` | 7787 |
| `embed-page` | 7208 |
