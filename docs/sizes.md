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
| `below-fold` | 20705 | 231778 | 41595 | – | 294078 |
| `upgrade` | 36272 | 219658 | 41595 | – | 297525 |
| `run` | 122747 | – | 22420 | – | 145167 |
| `run-click` | 20705 | – | 124462 | – | 145167 |
| `parts` | 125293 | – | 22420 | – | 147713 |
| `readonly-none` | 125293 | – | 22420 | 148911 | 296624 |
| `plain` | 128251 | – | 22420 | – | 150671 |
| `basic` | 252483 | – | 22420 | – | 274903 |
| `full` | 252483 | – | 41595 | 0 | 294078 |
| `headless` | – | – | – | – | – |
| `embed` | 270493 | – | 24862 | – | 295355 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20705 |
| `static-sheet` | 4983 |
| `upgrade` | 15567 |
| `controls` | 23250 |
| `snapshot` | 5891 |
| `pane` | 17136 |
| `playground` | 73879 |
| `not-loaded-words` | 12364 |
| `html` | 2232 |
| `diagnose` | 1190 |
| `control` | 14541 |
| `tabs` | 2087 |
| `output` | 8335 |
| `item-host` | 910 |
| `view-code` | 1784 |
| `view-rare` | 3069 |
| `view-formula` | 2319 |
| `view-trace` | 1412 |
| `view-long-table` | 1288 |
| `view-tags` | 2456 |
| `view-goals` | 745 |
| `view-diagnostics` | 1992 |
| `view-graph` | 5745 |
| `view-svg` | 3222 |
| `view-image` | 2172 |
| `view-file` | 1392 |
| `view-frame` | 10157 |
| `view-canvas` | 1629 |
| `site-view` | 896 |
| `two-versions` | 488 |
| `remote-notice` | 920 |
| `arranged` | 2259 |
| `parts` | 951 |
| `pane-toolbar` | 4544 |
| `items` | 14627 |
| `highlighter` | 19894 |
| `catalogue-check` | 849 |
| `titles` | 1336 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1469 |
| `editor-plain` | 4035 |
| `editor-lines` | 777 |
| `editor-basic` | 109635 |
| `editor-problems` | 1599 |
| `editor-search` | 5647 |
| `code-link` | 404 |
| `editor-lsp` | 7518 |
| `lsp-editor` | 397 |
| `editor-capable` | 1001 |
| `editor-refactor` | 1871 |
| `editor-pointer` | 539 |
| `editor-library` | 925 |
| `degradations` | 234 |
| `lsp` | 11384 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3730 |
| `bands` | 1390 |
| `marks-sheet` | 1105 |
| `diff-host` | 334 |
| `marks-lines` | 1750 |
| `marks-editor` | 814 |
| `notes` | 5368 |
| `notes-editor` | 2376 |
| `notes-button` | 4489 |
| `checks` | 384 |
| `hints` | 637 |
| `hidden-region` | 791 |
| `files-region` | 946 |
| `editor-markers` | 2879 |
| `diff` | 2146 |
| `compare` | 2154 |
| `follow` | 494 |
| `follow-editor` | 120 |
| `cells` | 737 |
| `remote` | 764 |
| `autorun` | 281 |
| `preload` | 774 |
| `input` | 1142 |
| `argv` | 205 |
| `canvas` | 627 |
| `input-live` | 875 |
| `steps` | 3692 |
| `stepper` | 1058 |
| `stepper-lines` | 678 |
| `input-line` | 1054 |
| `hints-region` | 5599 |
| `input-fields` | 1218 |
| `control-copy` | 2297 |
| `control-download` | 2963 |
| `control-share` | 454 |
| `control-check` | 343 |
| `control-exercise` | 2442 |
| `control-expand` | 238 |
| `control-pin` | 271 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 183 |
| `control-wrap` | 179 |
| `examples` | 434 |
| `storage-codec` | 2249 |
| `stored` | 3283 |
| `share` | 653 |
| `session` | 1934 |
| `session-chip` | 725 |
| `full-window` | 1668 |
| `markdown` | 16455 |
| `editor-vim` | 38605 |
| `engine` | 22420 |
| `ahead` | 1706 |
| `launch-remote` | 1883 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1712 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 21435 |
| `highlight` | 44833 |
| `highlight-build` | 62846 |
| `items-api` | 12877 |
| `highlight-sheet` | 5217 |
| `loader` | 2250 |
| `embed` | 16735 |
| `embed-frame` | 11127 |
| `embed-page` | 10682 |
