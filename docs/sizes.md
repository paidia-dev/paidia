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
| `below-fold` | 16387 | 214205 | 35571 | – | 266163 |
| `upgrade` | 28561 | 203735 | 35571 | – | 267867 |
| `run` | 103007 | – | 17109 | – | 120116 |
| `parts` | 105163 | – | 17109 | – | 122272 |
| `readonly-none` | 105163 | – | 17109 | 146047 | 268319 |
| `plain` | 108254 | – | 17109 | – | 125363 |
| `basic` | 230592 | – | 17109 | – | 247701 |
| `full` | 230592 | – | 35571 | 0 | 266163 |
| `headless` | – | – | – | – | – |
| `embed` | 247674 | – | 19450 | – | 267124 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16387 |
| `static-sheet` | 3226 |
| `upgrade` | 12174 |
| `controls` | 20123 |
| `snapshot` | 5293 |
| `pane` | 13395 |
| `playground` | 63022 |
| `html` | 2147 |
| `diagnose` | 658 |
| `control` | 12485 |
| `tabs` | 2078 |
| `output` | 3798 |
| `item-host` | 911 |
| `view-code` | 1692 |
| `view-rare` | 2608 |
| `view-formula` | 2297 |
| `view-trace` | 1384 |
| `view-long-table` | 1282 |
| `view-tags` | 2167 |
| `view-goals` | 737 |
| `view-diagnostics` | 1464 |
| `view-graph` | 4671 |
| `view-svg` | 1959 |
| `view-image` | 1473 |
| `view-file` | 1374 |
| `view-frame` | 8543 |
| `view-canvas` | 1607 |
| `site-view` | 744 |
| `remote-notice` | 908 |
| `arranged` | 2240 |
| `parts` | 952 |
| `pane-toolbar` | 4198 |
| `items` | 13170 |
| `highlighter` | 20706 |
| `catalogue-check` | 850 |
| `titles` | 1341 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3766 |
| `editor-lines` | 757 |
| `editor-basic` | 106234 |
| `editor-problems` | 1592 |
| `editor-search` | 5653 |
| `code-link` | 385 |
| `editor-lsp` | 7220 |
| `lsp-editor` | 392 |
| `editor-capable` | 962 |
| `editor-refactor` | 1473 |
| `editor-pointer` | 529 |
| `editor-library` | 897 |
| `degradations` | 227 |
| `lsp` | 10974 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3056 |
| `bands` | 1386 |
| `marks-sheet` | 1102 |
| `diff-host` | 334 |
| `marks-lines` | 1671 |
| `marks-editor` | 819 |
| `notes` | 3368 |
| `notes-editor` | 1755 |
| `notes-button` | 4230 |
| `checks` | 375 |
| `hints` | 677 |
| `files-region` | 905 |
| `editor-markers` | 2848 |
| `diff` | 1845 |
| `compare` | 2128 |
| `follow` | 490 |
| `follow-editor` | 113 |
| `cells` | 746 |
| `remote` | 567 |
| `autorun` | 286 |
| `preload` | 754 |
| `input` | 1168 |
| `argv` | 187 |
| `canvas` | 634 |
| `input-live` | 840 |
| `steps` | 3413 |
| `stepper` | 1059 |
| `stepper-lines` | 675 |
| `input-line` | 1189 |
| `hints-region` | 2395 |
| `input-fields` | 1131 |
| `control-copy` | 2010 |
| `control-download` | 3017 |
| `control-share` | 444 |
| `control-check` | 305 |
| `control-exercise` | 240 |
| `control-expand` | 235 |
| `control-pin` | 262 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 175 |
| `examples` | 348 |
| `storage-codec` | 1603 |
| `stored` | 1527 |
| `share` | 500 |
| `session` | 1813 |
| `session-chip` | 687 |
| `full-window` | 1748 |
| `markdown` | 16455 |
| `editor-vim` | 38628 |
| `engine` | 17109 |
| `ahead` | 1651 |
| `launch-remote` | 2466 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1597 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 17125 |
| `highlight` | 41509 |
| `highlight-build` | 59491 |
| `items-api` | 11258 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15690 |
| `embed-frame` | 8025 |
| `embed-page` | 7438 |
