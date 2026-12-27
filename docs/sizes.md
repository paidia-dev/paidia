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
| `below-fold` | 20726 | 232281 | 41522 | – | 294529 |
| `upgrade` | 36406 | 220034 | 41522 | – | 297962 |
| `run` | 123549 | – | 21853 | – | 145402 |
| `run-click` | 20726 | – | 124676 | – | 145402 |
| `parts` | 126102 | – | 21853 | – | 147955 |
| `readonly-none` | 126102 | – | 21853 | 149127 | 297082 |
| `plain` | 129005 | – | 21853 | – | 150858 |
| `basic` | 253007 | – | 21853 | – | 274860 |
| `full` | 253007 | – | 41522 | 0 | 294529 |
| `headless` | – | – | – | – | – |
| `embed` | 271344 | – | 24324 | – | 295668 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20726 |
| `static-sheet` | 4977 |
| `upgrade` | 15680 |
| `controls` | 23273 |
| `snapshot` | 6036 |
| `pane` | 17114 |
| `playground` | 74691 |
| `not-loaded-words` | 12494 |
| `html` | 2226 |
| `diagnose` | 1175 |
| `control` | 14469 |
| `tabs` | 2065 |
| `output` | 8497 |
| `item-host` | 903 |
| `view-code` | 1854 |
| `view-rare` | 3057 |
| `view-formula` | 2299 |
| `view-trace` | 1411 |
| `view-long-table` | 1297 |
| `view-tags` | 2458 |
| `view-goals` | 737 |
| `view-diagnostics` | 1979 |
| `view-graph` | 5703 |
| `view-svg` | 3184 |
| `view-image` | 2146 |
| `view-file` | 1351 |
| `view-frame` | 9934 |
| `view-canvas` | 1826 |
| `site-view` | 888 |
| `two-versions` | 480 |
| `remote-notice` | 904 |
| `arranged` | 2230 |
| `parts` | 942 |
| `pane-toolbar` | 4524 |
| `items` | 14740 |
| `highlighter` | 19910 |
| `catalogue-check` | 849 |
| `titles` | 1321 |
| `highlight-translate` | 17750 |
| `editor-keys` | 1455 |
| `editor-plain` | 4001 |
| `editor-lines` | 757 |
| `editor-basic` | 109341 |
| `editor-problems` | 1590 |
| `editor-search` | 5609 |
| `code-link` | 411 |
| `editor-lsp` | 8011 |
| `lsp-editor` | 395 |
| `editor-capable` | 987 |
| `editor-refactor` | 1881 |
| `editor-pointer` | 520 |
| `editor-library` | 921 |
| `degradations` | 230 |
| `lsp` | 11390 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3705 |
| `bands` | 1381 |
| `marks-sheet` | 1094 |
| `diff-host` | 334 |
| `marks-lines` | 1737 |
| `marks-editor` | 820 |
| `notes` | 5304 |
| `notes-editor` | 2360 |
| `notes-button` | 4441 |
| `checks` | 383 |
| `hints` | 629 |
| `hidden-region` | 790 |
| `files-region` | 924 |
| `editor-markers` | 2868 |
| `diff` | 2115 |
| `compare` | 2120 |
| `follow` | 526 |
| `follow-editor` | 111 |
| `cells` | 719 |
| `remote` | 868 |
| `autorun` | 287 |
| `preload` | 759 |
| `input` | 1132 |
| `argv` | 200 |
| `canvas` | 620 |
| `input-live` | 859 |
| `steps` | 3623 |
| `stepper` | 1058 |
| `stepper-lines` | 669 |
| `input-line` | 1054 |
| `hints-region` | 5565 |
| `input-fields` | 1214 |
| `control-copy` | 2284 |
| `control-download` | 2936 |
| `control-share` | 457 |
| `control-check` | 354 |
| `control-exercise` | 2424 |
| `control-expand` | 238 |
| `control-pin` | 267 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 177 |
| `control-wrap` | 178 |
| `examples` | 437 |
| `storage-codec` | 2215 |
| `stored` | 3280 |
| `share` | 656 |
| `session` | 1993 |
| `session-chip` | 717 |
| `full-window` | 1668 |
| `markdown` | 16436 |
| `editor-vim` | 38514 |
| `engine` | 21853 |
| `ahead` | 1685 |
| `unpack` | 83534 |
| `launch-remote` | 3466 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1691 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 457 |
| `sandbox-threads` | 862 |
| `dagre` | 14497 |
| `index` | 21436 |
| `highlight` | 45052 |
| `highlight-build` | 63069 |
| `items-api` | 13047 |
| `highlight-sheet` | 5180 |
| `loader` | 2229 |
| `embed` | 16829 |
| `embed-frame` | 10018 |
| `embed-page` | 9567 |
