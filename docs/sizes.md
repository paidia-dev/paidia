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
| `below-fold` | 16448 | 215288 | 35564 | – | 267300 |
| `upgrade` | 28623 | 204818 | 35564 | – | 269005 |
| `run` | 104260 | – | 17097 | – | 121357 |
| `parts` | 106409 | – | 17097 | – | 123506 |
| `readonly-none` | 106409 | – | 17097 | 145943 | 269449 |
| `plain` | 109504 | – | 17097 | – | 126601 |
| `basic` | 231736 | – | 17097 | – | 248833 |
| `full` | 231736 | – | 35564 | 0 | 267300 |
| `headless` | – | – | – | – | – |
| `embed` | 248719 | – | 19442 | – | 268161 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16448 |
| `static-sheet` | 3226 |
| `upgrade` | 12175 |
| `controls` | 20131 |
| `snapshot` | 5293 |
| `pane` | 13412 |
| `playground` | 64172 |
| `html` | 2147 |
| `diagnose` | 689 |
| `control` | 12490 |
| `tabs` | 2076 |
| `output` | 3771 |
| `item-host` | 909 |
| `view-code` | 1692 |
| `view-rare` | 2608 |
| `view-formula` | 2295 |
| `view-trace` | 1388 |
| `view-long-table` | 1283 |
| `view-tags` | 2163 |
| `view-goals` | 737 |
| `view-diagnostics` | 1457 |
| `view-graph` | 4665 |
| `view-svg` | 1957 |
| `view-image` | 1479 |
| `view-file` | 1372 |
| `view-frame` | 8557 |
| `view-canvas` | 1614 |
| `site-view` | 741 |
| `remote-notice` | 909 |
| `arranged` | 2240 |
| `parts` | 952 |
| `pane-toolbar` | 4202 |
| `items` | 13169 |
| `highlighter` | 20706 |
| `catalogue-check` | 850 |
| `titles` | 1341 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3763 |
| `editor-lines` | 756 |
| `editor-basic` | 106125 |
| `editor-problems` | 1594 |
| `editor-search` | 5651 |
| `code-link` | 385 |
| `editor-lsp` | 7222 |
| `lsp-editor` | 390 |
| `editor-capable` | 959 |
| `editor-refactor` | 1469 |
| `editor-pointer` | 530 |
| `editor-library` | 900 |
| `degradations` | 224 |
| `lsp` | 10979 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3142 |
| `bands` | 1386 |
| `marks-sheet` | 1095 |
| `diff-host` | 334 |
| `marks-lines` | 1661 |
| `marks-editor` | 812 |
| `notes` | 3319 |
| `notes-editor` | 1753 |
| `notes-button` | 4228 |
| `checks` | 371 |
| `hints` | 637 |
| `files-region` | 901 |
| `editor-markers` | 2853 |
| `diff` | 1863 |
| `compare` | 2130 |
| `follow` | 515 |
| `follow-editor` | 114 |
| `cells` | 731 |
| `remote` | 569 |
| `autorun` | 281 |
| `preload` | 758 |
| `input` | 1132 |
| `argv` | 196 |
| `canvas` | 633 |
| `input-live` | 834 |
| `steps` | 3414 |
| `stepper` | 1058 |
| `stepper-lines` | 678 |
| `input-line` | 1180 |
| `hints-region` | 2398 |
| `input-fields` | 1212 |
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
| `examples` | 347 |
| `storage-codec` | 1603 |
| `stored` | 1534 |
| `share` | 498 |
| `session` | 1805 |
| `session-chip` | 689 |
| `full-window` | 1742 |
| `markdown` | 16455 |
| `editor-vim` | 38639 |
| `engine` | 17097 |
| `ahead` | 1651 |
| `launch-remote` | 2468 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1595 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 17190 |
| `highlight` | 41519 |
| `highlight-build` | 59508 |
| `items-api` | 11272 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15684 |
| `embed-frame` | 8025 |
| `embed-page` | 7438 |
