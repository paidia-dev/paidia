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
| `below-fold` | 16401 | 214315 | 35552 | – | 266268 |
| `upgrade` | 28576 | 203845 | 35552 | – | 267973 |
| `run` | 103073 | – | 17103 | – | 120176 |
| `parts` | 105230 | – | 17103 | – | 122333 |
| `readonly-none` | 105230 | – | 17103 | 146092 | 268425 |
| `plain` | 108318 | – | 17103 | – | 125421 |
| `basic` | 230716 | – | 17103 | – | 247819 |
| `full` | 230716 | – | 35552 | 0 | 266268 |
| `headless` | – | – | – | – | – |
| `embed` | 247492 | – | 19439 | – | 266931 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16401 |
| `static-sheet` | 3226 |
| `upgrade` | 12175 |
| `controls` | 20131 |
| `snapshot` | 5293 |
| `pane` | 13436 |
| `playground` | 63009 |
| `html` | 2147 |
| `diagnose` | 689 |
| `control` | 12536 |
| `tabs` | 2076 |
| `output` | 3777 |
| `item-host` | 913 |
| `view-code` | 1689 |
| `view-rare` | 2605 |
| `view-formula` | 2292 |
| `view-trace` | 1379 |
| `view-long-table` | 1281 |
| `view-tags` | 2157 |
| `view-goals` | 742 |
| `view-diagnostics` | 1458 |
| `view-graph` | 4664 |
| `view-svg` | 1953 |
| `view-image` | 1472 |
| `view-file` | 1364 |
| `view-frame` | 8565 |
| `view-canvas` | 1612 |
| `site-view` | 744 |
| `remote-notice` | 910 |
| `arranged` | 2234 |
| `parts` | 952 |
| `pane-toolbar` | 4207 |
| `items` | 13165 |
| `highlighter` | 20706 |
| `catalogue-check` | 850 |
| `titles` | 1341 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3764 |
| `editor-lines` | 763 |
| `editor-basic` | 106292 |
| `editor-problems` | 1592 |
| `editor-search` | 5653 |
| `code-link` | 385 |
| `editor-lsp` | 7212 |
| `lsp-editor` | 391 |
| `editor-capable` | 964 |
| `editor-refactor` | 1471 |
| `editor-pointer` | 528 |
| `editor-library` | 894 |
| `degradations` | 233 |
| `lsp` | 10970 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3126 |
| `bands` | 1386 |
| `marks-sheet` | 1103 |
| `diff-host` | 334 |
| `marks-lines` | 1662 |
| `marks-editor` | 815 |
| `notes` | 3375 |
| `notes-editor` | 1755 |
| `notes-button` | 4225 |
| `checks` | 380 |
| `hints` | 669 |
| `files-region` | 905 |
| `editor-markers` | 2849 |
| `diff` | 1868 |
| `compare` | 2134 |
| `follow` | 514 |
| `follow-editor` | 114 |
| `cells` | 746 |
| `remote` | 568 |
| `autorun` | 281 |
| `preload` | 756 |
| `input` | 1164 |
| `argv` | 185 |
| `canvas` | 633 |
| `input-live` | 835 |
| `steps` | 3411 |
| `stepper` | 1058 |
| `stepper-lines` | 674 |
| `input-line` | 1189 |
| `hints-region` | 2387 |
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
| `stored` | 1524 |
| `share` | 507 |
| `session` | 1810 |
| `session-chip` | 694 |
| `full-window` | 1745 |
| `markdown` | 16455 |
| `editor-vim` | 38596 |
| `engine` | 17103 |
| `ahead` | 1653 |
| `launch-remote` | 2463 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1597 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 17140 |
| `highlight` | 41519 |
| `highlight-build` | 59508 |
| `items-api` | 11272 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15663 |
| `embed-frame` | 8025 |
| `embed-page` | 7438 |
