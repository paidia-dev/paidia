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
| `below-fold` | 19417 | 223642 | 39196 | – | 282255 |
| `upgrade` | 34196 | 212283 | 39196 | – | 285675 |
| `run` | 115150 | – | 20007 | – | 135157 |
| `run-click` | 19417 | – | 115740 | – | 135157 |
| `parts` | 117552 | – | 20007 | – | 137559 |
| `readonly-none` | 117552 | – | 20007 | 147098 | 284657 |
| `plain` | 120477 | – | 20007 | – | 140484 |
| `basic` | 243059 | – | 20007 | – | 263066 |
| `full` | 243059 | – | 39196 | 0 | 282255 |
| `headless` | – | – | – | – | – |
| `embed` | 260417 | – | 22254 | – | 282671 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 19417 |
| `static-sheet` | 4643 |
| `upgrade` | 14779 |
| `controls` | 21750 |
| `snapshot` | 5786 |
| `pane` | 14190 |
| `playground` | 71284 |
| `html` | 2088 |
| `diagnose` | 696 |
| `control` | 13028 |
| `tabs` | 2077 |
| `output` | 8805 |
| `item-host` | 902 |
| `view-code` | 1702 |
| `view-rare` | 2964 |
| `view-formula` | 2297 |
| `view-trace` | 1385 |
| `view-long-table` | 1287 |
| `view-tags` | 2427 |
| `view-goals` | 737 |
| `view-diagnostics` | 1747 |
| `view-graph` | 5747 |
| `view-svg` | 3131 |
| `view-image` | 2165 |
| `view-file` | 1362 |
| `view-frame` | 9838 |
| `view-canvas` | 1629 |
| `site-view` | 893 |
| `remote-notice` | 911 |
| `arranged` | 2240 |
| `parts` | 958 |
| `pane-toolbar` | 4499 |
| `items` | 14434 |
| `highlighter` | 19338 |
| `catalogue-check` | 844 |
| `titles` | 1313 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1477 |
| `editor-plain` | 3850 |
| `editor-lines` | 776 |
| `editor-basic` | 107930 |
| `editor-problems` | 1589 |
| `editor-search` | 5652 |
| `code-link` | 404 |
| `editor-lsp` | 7430 |
| `lsp-editor` | 394 |
| `editor-capable` | 1002 |
| `editor-refactor` | 1459 |
| `editor-pointer` | 536 |
| `editor-library` | 897 |
| `degradations` | 224 |
| `lsp` | 11489 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3734 |
| `bands` | 1374 |
| `marks-sheet` | 1085 |
| `diff-host` | 334 |
| `marks-lines` | 1701 |
| `marks-editor` | 821 |
| `notes` | 3237 |
| `notes-editor` | 2352 |
| `notes-button` | 4521 |
| `checks` | 387 |
| `hints` | 631 |
| `files-region` | 905 |
| `editor-markers` | 2849 |
| `diff` | 2022 |
| `compare` | 2135 |
| `follow` | 491 |
| `follow-editor` | 113 |
| `cells` | 740 |
| `remote` | 582 |
| `autorun` | 285 |
| `preload` | 761 |
| `input` | 1137 |
| `argv` | 196 |
| `canvas` | 632 |
| `input-live` | 843 |
| `steps` | 3737 |
| `stepper` | 1074 |
| `stepper-lines` | 675 |
| `input-line` | 1195 |
| `hints-region` | 3602 |
| `input-fields` | 1221 |
| `control-copy` | 2188 |
| `control-download` | 3034 |
| `control-share` | 445 |
| `control-check` | 305 |
| `control-exercise` | 240 |
| `control-expand` | 237 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 179 |
| `examples` | 403 |
| `storage-codec` | 1603 |
| `stored` | 1583 |
| `share` | 484 |
| `session` | 1848 |
| `session-chip` | 698 |
| `full-window` | 1711 |
| `markdown` | 16455 |
| `editor-vim` | 38595 |
| `engine` | 20007 |
| `ahead` | 1706 |
| `launch-remote` | 1883 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1712 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 20148 |
| `highlight` | 42761 |
| `highlight-build` | 60732 |
| `items-api` | 12595 |
| `highlight-sheet` | 5047 |
| `loader` | 2230 |
| `embed` | 16050 |
| `embed-frame` | 10607 |
| `embed-page` | 10192 |
