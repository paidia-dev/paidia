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
| `below-fold` | 16086 | 212558 | 34019 | – | 262663 |
| `upgrade` | 28182 | 202165 | 34019 | – | 264366 |
| `run` | 101131 | – | 17133 | – | 118264 |
| `parts` | 103280 | – | 17133 | – | 120413 |
| `readonly-none` | 103280 | – | 17133 | 144399 | 264812 |
| `plain` | 106406 | – | 17133 | – | 123539 |
| `basic` | 228644 | – | 17133 | – | 245777 |
| `full` | 228644 | – | 34019 | 0 | 262663 |
| `headless` | – | – | – | – | – |
| `embed` | 245378 | – | 19468 | – | 264846 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16086 |
| `static-sheet` | 3158 |
| `upgrade` | 12096 |
| `controls` | 19959 |
| `snapshot` | 5244 |
| `pane` | 12886 |
| `playground` | 61906 |
| `html` | 2148 |
| `diagnose` | 658 |
| `control` | 11461 |
| `tabs` | 2027 |
| `output` | 3792 |
| `item-host` | 907 |
| `view-code` | 1653 |
| `view-rare` | 2553 |
| `view-formula` | 2293 |
| `view-trace` | 1429 |
| `view-long-table` | 1292 |
| `view-tags` | 2146 |
| `view-goals` | 736 |
| `view-diagnostics` | 1406 |
| `view-graph` | 4631 |
| `view-svg` | 1953 |
| `view-image` | 1475 |
| `view-file` | 1361 |
| `view-frame` | 8641 |
| `view-canvas` | 1600 |
| `site-view` | 740 |
| `remote-notice` | 883 |
| `arranged` | 2234 |
| `parts` | 961 |
| `pane-toolbar` | 3652 |
| `items` | 13058 |
| `highlighter` | 20695 |
| `catalogue-check` | 850 |
| `titles` | 1327 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1478 |
| `editor-plain` | 3797 |
| `editor-lines` | 755 |
| `editor-basic` | 106176 |
| `editor-problems` | 1641 |
| `editor-search` | 5662 |
| `code-link` | 397 |
| `editor-lsp` | 7096 |
| `lsp-editor` | 370 |
| `editor-capable` | 968 |
| `editor-refactor` | 1427 |
| `editor-pointer` | 532 |
| `editor-library` | 894 |
| `degradations` | 225 |
| `lsp` | 9544 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3038 |
| `bands` | 1385 |
| `marks-sheet` | 1100 |
| `diff-host` | 334 |
| `marks-lines` | 1662 |
| `marks-editor` | 850 |
| `notes` | 3368 |
| `notes-editor` | 1782 |
| `notes-button` | 4217 |
| `checks` | 372 |
| `hints` | 664 |
| `files-region` | 926 |
| `editor-markers` | 2882 |
| `diff` | 1876 |
| `compare` | 2133 |
| `follow` | 486 |
| `follow-editor` | 113 |
| `cells` | 738 |
| `remote` | 566 |
| `autorun` | 280 |
| `preload` | 746 |
| `input` | 1164 |
| `argv` | 182 |
| `canvas` | 632 |
| `input-live` | 841 |
| `steps` | 3405 |
| `stepper` | 1105 |
| `stepper-lines` | 680 |
| `input-line` | 1187 |
| `hints-region` | 2392 |
| `input-fields` | 1117 |
| `control-copy` | 2021 |
| `control-download` | 3023 |
| `control-share` | 450 |
| `control-check` | 253 |
| `control-exercise` | 240 |
| `control-expand` | 237 |
| `control-pin` | 270 |
| `control-server` | 326 |
| `control-session` | 188 |
| `control-steps` | 268 |
| `control-history` | 177 |
| `control-undo` | 128 |
| `control-wrap` | 176 |
| `examples` | 348 |
| `storage-codec` | 1603 |
| `stored` | 1528 |
| `share` | 501 |
| `session` | 1809 |
| `session-chip` | 684 |
| `full-window` | 1744 |
| `markdown` | 16455 |
| `editor-vim` | 38619 |
| `engine` | 17133 |
| `ahead` | 1659 |
| `launch-remote` | 2459 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1603 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 16829 |
| `highlight` | 41205 |
| `highlight-build` | 59186 |
| `items-api` | 11221 |
| `highlight-sheet` | 4362 |
| `loader` | 2258 |
| `embed` | 15652 |
| `embed-frame` | 7079 |
| `embed-page` | 6423 |
