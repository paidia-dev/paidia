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
| `below-fold` | 16185 | 214185 | 35543 | – | 265913 |
| `upgrade` | 28303 | 203774 | 35543 | – | 267620 |
| `run` | 102876 | – | 17108 | – | 119984 |
| `parts` | 105030 | – | 17108 | – | 122138 |
| `readonly-none` | 105030 | – | 17108 | 145929 | 268067 |
| `plain` | 108108 | – | 17108 | – | 125216 |
| `basic` | 230370 | – | 17108 | – | 247478 |
| `full` | 230370 | – | 35543 | 0 | 265913 |
| `headless` | – | – | – | – | – |
| `embed` | 247350 | – | 19452 | – | 266802 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16185 |
| `static-sheet` | 3226 |
| `upgrade` | 12118 |
| `controls` | 19898 |
| `snapshot` | 5258 |
| `pane` | 13419 |
| `playground` | 63078 |
| `html` | 2148 |
| `diagnose` | 658 |
| `control` | 12504 |
| `tabs` | 2083 |
| `output` | 3779 |
| `item-host` | 910 |
| `view-code` | 1687 |
| `view-rare` | 2613 |
| `view-formula` | 2296 |
| `view-trace` | 1379 |
| `view-long-table` | 1283 |
| `view-tags` | 2154 |
| `view-goals` | 742 |
| `view-diagnostics` | 1467 |
| `view-graph` | 4671 |
| `view-svg` | 1954 |
| `view-image` | 1472 |
| `view-file` | 1373 |
| `view-frame` | 8555 |
| `view-canvas` | 1625 |
| `site-view` | 744 |
| `remote-notice` | 909 |
| `arranged` | 2238 |
| `parts` | 967 |
| `pane-toolbar` | 4215 |
| `items` | 13079 |
| `highlighter` | 20695 |
| `catalogue-check` | 846 |
| `titles` | 1338 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1474 |
| `editor-plain` | 3758 |
| `editor-lines` | 759 |
| `editor-basic` | 106161 |
| `editor-problems` | 1593 |
| `editor-search` | 5658 |
| `code-link` | 397 |
| `editor-lsp` | 7211 |
| `lsp-editor` | 392 |
| `editor-capable` | 954 |
| `editor-refactor` | 1471 |
| `editor-pointer` | 529 |
| `editor-library` | 896 |
| `degradations` | 225 |
| `lsp` | 10956 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3053 |
| `bands` | 1384 |
| `marks-sheet` | 1100 |
| `diff-host` | 334 |
| `marks-lines` | 1662 |
| `marks-editor` | 816 |
| `notes` | 3367 |
| `notes-editor` | 1748 |
| `notes-button` | 4213 |
| `checks` | 379 |
| `hints` | 669 |
| `files-region` | 901 |
| `editor-markers` | 2854 |
| `diff` | 1863 |
| `compare` | 2141 |
| `follow` | 491 |
| `follow-editor` | 113 |
| `cells` | 746 |
| `remote` | 569 |
| `autorun` | 284 |
| `preload` | 756 |
| `input` | 1168 |
| `argv` | 185 |
| `canvas` | 633 |
| `input-live` | 842 |
| `steps` | 3406 |
| `stepper` | 1060 |
| `stepper-lines` | 675 |
| `input-line` | 1193 |
| `hints-region` | 2397 |
| `input-fields` | 1127 |
| `control-copy` | 2016 |
| `control-download` | 3025 |
| `control-share` | 450 |
| `control-check` | 328 |
| `control-exercise` | 240 |
| `control-expand` | 238 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 177 |
| `examples` | 353 |
| `storage-codec` | 1603 |
| `stored` | 1524 |
| `share` | 501 |
| `session` | 1814 |
| `session-chip` | 690 |
| `full-window` | 1738 |
| `markdown` | 16455 |
| `editor-vim` | 38645 |
| `engine` | 17108 |
| `ahead` | 1655 |
| `launch-remote` | 2463 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1594 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 16919 |
| `highlight` | 41224 |
| `highlight-build` | 59205 |
| `items-api` | 11227 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15678 |
| `embed-frame` | 7787 |
| `embed-page` | 7208 |
