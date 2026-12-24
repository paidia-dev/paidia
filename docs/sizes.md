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
| `below-fold` | 16180 | 212472 | 34006 | – | 262658 |
| `upgrade` | 28279 | 202075 | 34006 | – | 264360 |
| `run` | 101184 | – | 17110 | – | 118294 |
| `parts` | 103346 | – | 17110 | – | 120456 |
| `readonly-none` | 103346 | – | 17110 | 144364 | 264820 |
| `plain` | 106467 | – | 17110 | – | 123577 |
| `basic` | 228652 | – | 17110 | – | 245762 |
| `full` | 228652 | – | 34006 | 0 | 262658 |
| `headless` | – | – | – | – | – |
| `embed` | 245519 | – | 19467 | – | 264986 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16180 |
| `static-sheet` | 3161 |
| `upgrade` | 12099 |
| `controls` | 19835 |
| `snapshot` | 5244 |
| `pane` | 12888 |
| `playground` | 61987 |
| `html` | 2148 |
| `diagnose` | 658 |
| `control` | 11482 |
| `tabs` | 2038 |
| `output` | 3784 |
| `item-host` | 912 |
| `view-code` | 1665 |
| `view-rare` | 2549 |
| `view-formula` | 2301 |
| `view-trace` | 1428 |
| `view-long-table` | 1296 |
| `view-tags` | 2157 |
| `view-goals` | 740 |
| `view-diagnostics` | 1404 |
| `view-graph` | 4621 |
| `view-svg` | 1960 |
| `view-image` | 1478 |
| `view-file` | 1379 |
| `view-frame` | 8649 |
| `view-canvas` | 1609 |
| `site-view` | 743 |
| `remote-notice` | 892 |
| `arranged` | 2241 |
| `parts` | 961 |
| `pane-toolbar` | 3663 |
| `items` | 13072 |
| `highlighter` | 20695 |
| `catalogue-check` | 851 |
| `titles` | 1340 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3802 |
| `editor-lines` | 759 |
| `editor-basic` | 106128 |
| `editor-problems` | 1640 |
| `editor-search` | 5672 |
| `code-link` | 397 |
| `editor-lsp` | 7091 |
| `lsp-editor` | 371 |
| `editor-capable` | 961 |
| `editor-refactor` | 1421 |
| `editor-pointer` | 529 |
| `editor-library` | 896 |
| `degradations` | 226 |
| `lsp` | 9558 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3041 |
| `bands` | 1388 |
| `marks-sheet` | 1101 |
| `diff-host` | 334 |
| `marks-lines` | 1663 |
| `marks-editor` | 848 |
| `notes` | 3372 |
| `notes-editor` | 1781 |
| `notes-button` | 4223 |
| `checks` | 379 |
| `hints` | 686 |
| `files-region` | 931 |
| `editor-markers` | 2886 |
| `diff` | 1878 |
| `compare` | 2136 |
| `follow` | 490 |
| `follow-editor` | 112 |
| `cells` | 751 |
| `remote` | 578 |
| `autorun` | 286 |
| `preload` | 757 |
| `input` | 1178 |
| `argv` | 185 |
| `canvas` | 632 |
| `input-live` | 843 |
| `steps` | 3410 |
| `stepper` | 1105 |
| `stepper-lines` | 677 |
| `input-line` | 1190 |
| `hints-region` | 2394 |
| `input-fields` | 1118 |
| `control-copy` | 2021 |
| `control-download` | 3023 |
| `control-share` | 450 |
| `control-check` | 253 |
| `control-exercise` | 240 |
| `control-expand` | 245 |
| `control-pin` | 269 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 179 |
| `examples` | 354 |
| `storage-codec` | 1603 |
| `stored` | 1526 |
| `share` | 501 |
| `session` | 1812 |
| `session-chip` | 689 |
| `full-window` | 1747 |
| `markdown` | 16455 |
| `editor-vim` | 38588 |
| `engine` | 17110 |
| `ahead` | 1651 |
| `launch-remote` | 2466 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1594 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 16919 |
| `highlight` | 41213 |
| `highlight-build` | 59194 |
| `items-api` | 11221 |
| `highlight-sheet` | 4363 |
| `loader` | 2258 |
| `embed` | 15663 |
| `embed-frame` | 7787 |
| `embed-page` | 7208 |
