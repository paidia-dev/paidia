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
| `below-fold` | 16404 | 214328 | 35565 | – | 266297 |
| `upgrade` | 28578 | 203858 | 35565 | – | 268001 |
| `run` | 103072 | – | 17110 | – | 120182 |
| `parts` | 105222 | – | 17110 | – | 122332 |
| `readonly-none` | 105222 | – | 17110 | 146115 | 268447 |
| `plain` | 108318 | – | 17110 | – | 125428 |
| `basic` | 230732 | – | 17110 | – | 247842 |
| `full` | 230732 | – | 35565 | 0 | 266297 |
| `headless` | – | – | – | – | – |
| `embed` | 247619 | – | 19448 | – | 267067 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16404 |
| `static-sheet` | 3226 |
| `upgrade` | 12174 |
| `controls` | 20131 |
| `snapshot` | 5293 |
| `pane` | 13435 |
| `playground` | 63028 |
| `html` | 2147 |
| `diagnose` | 689 |
| `control` | 12524 |
| `tabs` | 2082 |
| `output` | 3781 |
| `item-host` | 912 |
| `view-code` | 1693 |
| `view-rare` | 2606 |
| `view-formula` | 2299 |
| `view-trace` | 1379 |
| `view-long-table` | 1285 |
| `view-tags` | 2161 |
| `view-goals` | 740 |
| `view-diagnostics` | 1461 |
| `view-graph` | 4667 |
| `view-svg` | 1956 |
| `view-image` | 1475 |
| `view-file` | 1352 |
| `view-frame` | 8560 |
| `view-canvas` | 1617 |
| `site-view` | 743 |
| `remote-notice` | 910 |
| `arranged` | 2243 |
| `parts` | 952 |
| `pane-toolbar` | 4217 |
| `items` | 13167 |
| `highlighter` | 20706 |
| `catalogue-check` | 850 |
| `titles` | 1341 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3765 |
| `editor-lines` | 757 |
| `editor-basic` | 106309 |
| `editor-problems` | 1593 |
| `editor-search` | 5652 |
| `code-link` | 385 |
| `editor-lsp` | 7207 |
| `lsp-editor` | 393 |
| `editor-capable` | 964 |
| `editor-refactor` | 1470 |
| `editor-pointer` | 530 |
| `editor-library` | 893 |
| `degradations` | 233 |
| `lsp` | 10979 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3054 |
| `bands` | 1385 |
| `marks-sheet` | 1102 |
| `diff-host` | 334 |
| `marks-lines` | 1669 |
| `marks-editor` | 816 |
| `notes` | 3374 |
| `notes-editor` | 1753 |
| `notes-button` | 4229 |
| `checks` | 376 |
| `hints` | 669 |
| `files-region` | 901 |
| `editor-markers` | 2852 |
| `diff` | 1872 |
| `compare` | 2129 |
| `follow` | 492 |
| `follow-editor` | 113 |
| `cells` | 752 |
| `remote` | 565 |
| `autorun` | 285 |
| `preload` | 752 |
| `input` | 1168 |
| `argv` | 188 |
| `canvas` | 629 |
| `input-live` | 835 |
| `steps` | 3411 |
| `stepper` | 1059 |
| `stepper-lines` | 680 |
| `input-line` | 1199 |
| `hints-region` | 2396 |
| `input-fields` | 1134 |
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
| `examples` | 350 |
| `storage-codec` | 1603 |
| `stored` | 1526 |
| `share` | 500 |
| `session` | 1810 |
| `session-chip` | 697 |
| `full-window` | 1747 |
| `markdown` | 16455 |
| `editor-vim` | 38616 |
| `engine` | 17110 |
| `ahead` | 1652 |
| `launch-remote` | 2465 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1598 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 17143 |
| `highlight` | 41519 |
| `highlight-build` | 59508 |
| `items-api` | 11272 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15666 |
| `embed-frame` | 8025 |
| `embed-page` | 7438 |
