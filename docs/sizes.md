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
| `below-fold` | 13975 | 188843 | 28437 | – | 231255 |
| `upgrade` | 23571 | 180952 | 28437 | – | 232960 |
| `run` | 79604 | – | 12707 | – | 92311 |
| `parts` | 81673 | – | 12707 | – | 94380 |
| `readonly-none` | 81673 | – | 12707 | 138944 | 233324 |
| `plain` | 84615 | – | 12707 | – | 97322 |
| `basic` | 202818 | – | 12707 | – | 215525 |
| `full` | 202818 | – | 28437 | – | 231255 |
| `headless` | – | – | – | – | – |
| `embed` | 216285 | – | 14714 | – | 230999 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13975 |
| `static-sheet` | 1236 |
| `upgrade` | 9596 |
| `controls` | 16576 |
| `snapshot` | 3786 |
| `pane` | 9749 |
| `playground` | 47565 |
| `html` | 1839 |
| `diagnose` | 555 |
| `control` | 8959 |
| `output` | 1615 |
| `item-host` | 715 |
| `view-code` | 1412 |
| `view-rare` | 1269 |
| `view-tags` | 2134 |
| `view-goals` | 738 |
| `view-diagnostics` | 794 |
| `view-graph` | 3211 |
| `view-svg` | 923 |
| `view-frame` | 3311 |
| `site-view` | 711 |
| `remote-notice` | 813 |
| `pane-toolbar` | 2510 |
| `items` | 10581 |
| `highlighter` | 20668 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1470 |
| `editor-plain` | 3541 |
| `editor-lines` | 755 |
| `editor-basic` | 101912 |
| `editor-lsp` | 7681 |
| `lsp-editor` | 352 |
| `editor-capable` | 959 |
| `editor-refactor` | 1427 |
| `degradations` | 222 |
| `lsp` | 7815 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2592 |
| `bands` | 1145 |
| `marks-sheet` | 861 |
| `diff-host` | 334 |
| `marks-editor` | 786 |
| `notes` | 2419 |
| `notes-editor` | 1857 |
| `notes-lines` | 1195 |
| `editor-markers` | 2704 |
| `diff` | 1568 |
| `compare` | 1830 |
| `follow` | 481 |
| `follow-editor` | 113 |
| `cells` | 739 |
| `remote` | 570 |
| `autorun` | 281 |
| `input` | 888 |
| `argv` | 182 |
| `input-live` | 838 |
| `steps` | 2416 |
| `stepper` | 1101 |
| `stepper-lines` | 694 |
| `input-line` | 1087 |
| `input-fields` | 1027 |
| `control-copy` | 1141 |
| `control-download` | 1356 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 277 |
| `examples` | 325 |
| `storage-codec` | 1603 |
| `stored` | 860 |
| `share` | 485 |
| `session` | 1446 |
| `session-chip` | 499 |
| `markdown` | 16455 |
| `editor-vim` | 35792 |
| `engine` | 12707 |
| `launch-remote` | 2423 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14702 |
| `highlight` | 37228 |
| `highlight-build` | 55206 |
| `items-api` | 7615 |
| `highlight-sheet` | 3566 |
| `loader` | 2258 |
| `embed` | 12514 |
| `embed-frame` | 5637 |
| `embed-page` | 4980 |
