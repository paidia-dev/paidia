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
| `below-fold` | 13919 | 188334 | 28437 | – | 230690 |
| `upgrade` | 23486 | 180473 | 28437 | – | 232396 |
| `run` | 79049 | – | 12716 | – | 91765 |
| `parts` | 81122 | – | 12716 | – | 93838 |
| `readonly-none` | 81122 | – | 12716 | 138925 | 232763 |
| `plain` | 84055 | – | 12716 | – | 96771 |
| `basic` | 202253 | – | 12716 | – | 214969 |
| `full` | 202253 | – | 28437 | – | 230690 |
| `headless` | – | – | – | – | – |
| `embed` | 215837 | – | 14742 | – | 230579 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13919 |
| `static-sheet` | 1236 |
| `upgrade` | 9567 |
| `controls` | 16574 |
| `snapshot` | 3765 |
| `pane` | 9689 |
| `playground` | 47128 |
| `html` | 1839 |
| `diagnose` | 555 |
| `control` | 8927 |
| `output` | 1612 |
| `item-host` | 714 |
| `view-code` | 1414 |
| `view-rare` | 1274 |
| `view-tags` | 2137 |
| `view-goals` | 692 |
| `view-diagnostics` | 800 |
| `view-graph` | 3208 |
| `view-svg` | 924 |
| `view-frame` | 3303 |
| `site-view` | 711 |
| `remote-notice` | 818 |
| `pane-toolbar` | 2515 |
| `items` | 10553 |
| `highlighter` | 20668 |
| `catalogue-check` | 875 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1469 |
| `editor-plain` | 3537 |
| `editor-lines` | 758 |
| `editor-basic` | 101903 |
| `editor-lsp` | 7652 |
| `lsp-editor` | 356 |
| `editor-capable` | 965 |
| `editor-refactor` | 1430 |
| `degradations` | 230 |
| `lsp` | 7831 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2590 |
| `bands` | 1149 |
| `marks-sheet` | 860 |
| `diff-host` | 334 |
| `marks-editor` | 777 |
| `notes` | 2611 |
| `notes-editor` | 1858 |
| `notes-lines` | 1195 |
| `editor-markers` | 2701 |
| `diff` | 1545 |
| `compare` | 1832 |
| `follow` | 482 |
| `follow-editor` | 113 |
| `cells` | 745 |
| `remote` | 568 |
| `autorun` | 287 |
| `input` | 902 |
| `argv` | 189 |
| `input-live` | 862 |
| `steps` | 2416 |
| `stepper` | 1103 |
| `stepper-lines` | 692 |
| `input-line` | 1094 |
| `input-fields` | 1034 |
| `control-copy` | 1109 |
| `control-download` | 1356 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 251 |
| `examples` | 339 |
| `storage-codec` | 1603 |
| `stored` | 860 |
| `share` | 490 |
| `session` | 1442 |
| `session-chip` | 498 |
| `markdown` | 16455 |
| `editor-vim` | 35743 |
| `engine` | 12716 |
| `launch-remote` | 2431 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14647 |
| `highlight` | 37195 |
| `highlight-build` | 55173 |
| `items-api` | 7548 |
| `highlight-sheet` | 3565 |
| `loader` | 2258 |
| `embed` | 12523 |
| `embed-frame` | 5634 |
| `embed-page` | 4959 |
