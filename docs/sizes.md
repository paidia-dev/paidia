# Sizes

What a page downloads of the elements, in brotli bytes (quality 11), as last recorded by
`node packages/element/sizes.ts <dir> --write` (do not edit it by hand). Without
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
| `below-fold` | 16448 | 215443 | 35500 | – | 267391 |
| `upgrade` | 28624 | 204973 | 35500 | – | 269097 |
| `run` | 104285 | – | 17061 | – | 121346 |
| `parts` | 106439 | – | 17061 | – | 123500 |
| `readonly-none` | 106439 | – | 17061 | 146045 | 269545 |
| `plain` | 109534 | – | 17061 | – | 126595 |
| `basic` | 231891 | – | 17061 | – | 248952 |
| `full` | 231891 | – | 35500 | 0 | 267391 |
| `headless` | – | – | – | – | – |
| `embed` | 248798 | – | 19400 | – | 268198 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16448 |
| `static-sheet` | 3226 |
| `upgrade` | 12176 |
| `controls` | 20131 |
| `snapshot` | 5293 |
| `pane` | 13430 |
| `playground` | 64203 |
| `html` | 2147 |
| `diagnose` | 689 |
| `control` | 12511 |
| `tabs` | 2095 |
| `output` | 3788 |
| `item-host` | 910 |
| `view-code` | 1692 |
| `view-rare` | 2612 |
| `view-formula` | 2299 |
| `view-trace` | 1391 |
| `view-long-table` | 1299 |
| `view-tags` | 2171 |
| `view-goals` | 741 |
| `view-diagnostics` | 1470 |
| `view-graph` | 4671 |
| `view-svg` | 1963 |
| `view-image` | 1469 |
| `view-file` | 1345 |
| `view-frame` | 8579 |
| `view-canvas` | 1629 |
| `site-view` | 755 |
| `remote-notice` | 914 |
| `arranged` | 2237 |
| `parts` | 952 |
| `pane-toolbar` | 4201 |
| `items` | 13169 |
| `highlighter` | 20706 |
| `catalogue-check` | 850 |
| `titles` | 1341 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3768 |
| `editor-lines` | 754 |
| `editor-basic` | 106255 |
| `editor-problems` | 1594 |
| `editor-search` | 5650 |
| `code-link` | 385 |
| `editor-lsp` | 7200 |
| `lsp-editor` | 393 |
| `editor-capable` | 954 |
| `editor-refactor` | 1469 |
| `editor-pointer` | 531 |
| `editor-library` | 893 |
| `degradations` | 230 |
| `lsp` | 10970 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3140 |
| `bands` | 1387 |
| `marks-sheet` | 1101 |
| `diff-host` | 334 |
| `marks-lines` | 1670 |
| `marks-editor` | 816 |
| `notes` | 3322 |
| `notes-editor` | 1754 |
| `notes-button` | 4234 |
| `checks` | 375 |
| `hints` | 641 |
| `files-region` | 901 |
| `editor-markers` | 2856 |
| `diff` | 1874 |
| `compare` | 2133 |
| `follow` | 491 |
| `follow-editor` | 112 |
| `cells` | 731 |
| `remote` | 568 |
| `autorun` | 281 |
| `preload` | 760 |
| `input` | 1135 |
| `argv` | 197 |
| `canvas` | 628 |
| `input-live` | 834 |
| `steps` | 3411 |
| `stepper` | 1057 |
| `stepper-lines` | 675 |
| `input-line` | 1185 |
| `hints-region` | 2396 |
| `input-fields` | 1236 |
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
| `stored` | 1534 |
| `share` | 508 |
| `session` | 1811 |
| `session-chip` | 693 |
| `full-window` | 1755 |
| `markdown` | 16455 |
| `editor-vim` | 38617 |
| `engine` | 17061 |
| `ahead` | 1657 |
| `launch-remote` | 2466 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1712 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 17189 |
| `highlight` | 41519 |
| `highlight-build` | 59508 |
| `items-api` | 11272 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15682 |
| `embed-frame` | 8025 |
| `embed-page` | 7438 |
