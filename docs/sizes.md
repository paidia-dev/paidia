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
| `below-fold` | 20308 | 229842 | 41099 | – | 291249 |
| `upgrade` | 35883 | 217723 | 41099 | – | 294705 |
| `run` | 120511 | – | 22036 | – | 142547 |
| `run-click` | 20308 | – | 122239 | – | 142547 |
| `parts` | 123054 | – | 22036 | – | 145090 |
| `readonly-none` | 123054 | – | 22036 | 148702 | 293792 |
| `plain` | 126025 | – | 22036 | – | 148061 |
| `basic` | 250150 | – | 22036 | – | 272186 |
| `full` | 250150 | – | 41099 | 0 | 291249 |
| `headless` | – | – | – | – | – |
| `embed` | 268079 | – | 24439 | – | 292518 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20308 |
| `static-sheet` | 4983 |
| `upgrade` | 15575 |
| `controls` | 22847 |
| `snapshot` | 5905 |
| `pane` | 16788 |
| `playground` | 72422 |
| `not-loaded-words` | 12368 |
| `html` | 2239 |
| `diagnose` | 1190 |
| `control` | 14222 |
| `tabs` | 2082 |
| `output` | 8332 |
| `item-host` | 912 |
| `view-code` | 1777 |
| `view-rare` | 3067 |
| `view-formula` | 2321 |
| `view-trace` | 1395 |
| `view-long-table` | 1298 |
| `view-tags` | 2450 |
| `view-goals` | 739 |
| `view-diagnostics` | 1997 |
| `view-graph` | 5744 |
| `view-svg` | 3212 |
| `view-image` | 2153 |
| `view-file` | 1349 |
| `view-frame` | 10087 |
| `view-canvas` | 1626 |
| `site-view` | 894 |
| `two-versions` | 480 |
| `remote-notice` | 985 |
| `arranged` | 2252 |
| `parts` | 958 |
| `pane-toolbar` | 4548 |
| `items` | 14648 |
| `highlighter` | 19932 |
| `catalogue-check` | 847 |
| `titles` | 1340 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1475 |
| `editor-plain` | 4039 |
| `editor-lines` | 773 |
| `editor-basic` | 109494 |
| `editor-problems` | 1589 |
| `editor-search` | 5649 |
| `code-link` | 401 |
| `editor-lsp` | 7455 |
| `lsp-editor` | 397 |
| `editor-capable` | 997 |
| `editor-refactor` | 1494 |
| `editor-pointer` | 536 |
| `editor-library` | 919 |
| `degradations` | 222 |
| `lsp` | 11334 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3738 |
| `bands` | 1385 |
| `marks-sheet` | 1102 |
| `diff-host` | 334 |
| `marks-lines` | 1756 |
| `marks-editor` | 818 |
| `notes` | 5369 |
| `notes-editor` | 2378 |
| `notes-button` | 4478 |
| `checks` | 383 |
| `hints` | 629 |
| `hidden-region` | 789 |
| `files-region` | 943 |
| `editor-markers` | 2879 |
| `diff` | 2112 |
| `compare` | 2146 |
| `follow` | 496 |
| `follow-editor` | 111 |
| `cells` | 739 |
| `remote` | 622 |
| `autorun` | 286 |
| `preload` | 760 |
| `input` | 1133 |
| `argv` | 197 |
| `canvas` | 628 |
| `input-live` | 840 |
| `steps` | 3599 |
| `stepper` | 1057 |
| `stepper-lines` | 674 |
| `input-line` | 1201 |
| `hints-region` | 5586 |
| `input-fields` | 1222 |
| `control-copy` | 2297 |
| `control-download` | 2965 |
| `control-share` | 461 |
| `control-check` | 339 |
| `control-exercise` | 2439 |
| `control-expand` | 236 |
| `control-pin` | 262 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 177 |
| `control-wrap` | 182 |
| `examples` | 436 |
| `storage-codec` | 2176 |
| `stored` | 3292 |
| `share` | 656 |
| `session` | 1863 |
| `session-chip` | 721 |
| `full-window` | 1680 |
| `markdown` | 16455 |
| `editor-vim` | 38621 |
| `engine` | 22036 |
| `ahead` | 1705 |
| `launch-remote` | 1883 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1711 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 21034 |
| `highlight` | 44488 |
| `highlight-build` | 62502 |
| `items-api` | 12899 |
| `highlight-sheet` | 5217 |
| `loader` | 2260 |
| `embed` | 16719 |
| `embed-frame` | 11098 |
| `embed-page` | 10655 |
