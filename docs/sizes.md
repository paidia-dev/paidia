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
| `below-fold` | 19433 | 223804 | 38684 | – | 281921 |
| `upgrade` | 34087 | 212572 | 38684 | – | 285343 |
| `run` | 114473 | – | 19503 | – | 133976 |
| `run-click` | 19433 | – | 114543 | – | 133976 |
| `parts` | 116894 | – | 19503 | – | 136397 |
| `readonly-none` | 116894 | – | 19503 | 147945 | 284342 |
| `plain` | 119803 | – | 19503 | – | 139306 |
| `basic` | 243237 | – | 19503 | – | 262740 |
| `full` | 243237 | – | 38684 | 0 | 281921 |
| `headless` | – | – | – | – | – |
| `embed` | 260414 | – | 21783 | – | 282197 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 19433 |
| `static-sheet` | 4630 |
| `upgrade` | 14654 |
| `controls` | 22126 |
| `snapshot` | 5668 |
| `pane` | 14208 |
| `playground` | 70349 |
| `html` | 2088 |
| `diagnose` | 696 |
| `control` | 13057 |
| `tabs` | 2088 |
| `output` | 8706 |
| `item-host` | 918 |
| `view-code` | 1702 |
| `view-rare` | 2756 |
| `view-formula` | 2294 |
| `view-trace` | 1380 |
| `view-long-table` | 1285 |
| `view-tags` | 2434 |
| `view-goals` | 749 |
| `view-diagnostics` | 1749 |
| `view-graph` | 4728 |
| `view-svg` | 2283 |
| `view-image` | 1475 |
| `view-file` | 1347 |
| `view-frame` | 9752 |
| `view-canvas` | 1637 |
| `site-view` | 891 |
| `remote-notice` | 910 |
| `arranged` | 2247 |
| `parts` | 958 |
| `pane-toolbar` | 4264 |
| `items` | 14305 |
| `highlighter` | 20663 |
| `catalogue-check` | 849 |
| `titles` | 1318 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1474 |
| `editor-plain` | 3856 |
| `editor-lines` | 792 |
| `editor-basic` | 107463 |
| `editor-problems` | 1589 |
| `editor-search` | 5644 |
| `code-link` | 387 |
| `editor-lsp` | 7437 |
| `lsp-editor` | 394 |
| `editor-capable` | 1012 |
| `editor-refactor` | 1463 |
| `editor-pointer` | 543 |
| `editor-library` | 897 |
| `degradations` | 228 |
| `lsp` | 11476 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3735 |
| `bands` | 1368 |
| `marks-sheet` | 1085 |
| `diff-host` | 334 |
| `marks-lines` | 1695 |
| `marks-editor` | 822 |
| `notes` | 3230 |
| `notes-editor` | 2351 |
| `notes-button` | 4537 |
| `checks` | 374 |
| `hints` | 625 |
| `files-region` | 906 |
| `editor-markers` | 2855 |
| `diff` | 1865 |
| `compare` | 2131 |
| `follow` | 497 |
| `follow-editor` | 113 |
| `cells` | 743 |
| `remote` | 587 |
| `autorun` | 288 |
| `preload` | 762 |
| `input` | 1119 |
| `argv` | 202 |
| `canvas` | 636 |
| `input-live` | 839 |
| `steps` | 3739 |
| `stepper` | 1074 |
| `stepper-lines` | 676 |
| `input-line` | 1193 |
| `hints-region` | 3604 |
| `input-fields` | 1217 |
| `control-copy` | 2016 |
| `control-download` | 3029 |
| `control-share` | 445 |
| `control-check` | 331 |
| `control-exercise` | 240 |
| `control-expand` | 238 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 176 |
| `examples` | 350 |
| `storage-codec` | 1603 |
| `stored` | 1573 |
| `share` | 485 |
| `session` | 1839 |
| `session-chip` | 692 |
| `full-window` | 1714 |
| `markdown` | 16455 |
| `editor-vim` | 38587 |
| `engine` | 19503 |
| `ahead` | 1705 |
| `launch-remote` | 1885 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1705 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 20160 |
| `highlight` | 43961 |
| `highlight-build` | 61950 |
| `items-api` | 11667 |
| `highlight-sheet` | 5027 |
| `loader` | 2258 |
| `embed` | 15867 |
| `embed-frame` | 10533 |
| `embed-page` | 10114 |
