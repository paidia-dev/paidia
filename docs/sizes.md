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
| `below-fold` | 13036 | 188230 | 28446 | – | 229712 |
| `upgrade` | 22606 | 180363 | 28446 | – | 231415 |
| `run` | 78018 | – | 12744 | – | 90762 |
| `parts` | 80068 | – | 12744 | – | 92812 |
| `readonly-none` | 80068 | – | 12744 | 138950 | 231762 |
| `plain` | 83026 | – | 12744 | – | 95770 |
| `basic` | 201266 | – | 12744 | – | 214010 |
| `full` | 201266 | – | 28446 | – | 229712 |
| `headless` | – | – | – | – | – |
| `embed` | 215134 | – | 14761 | – | 229895 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13036 |
| `static-sheet` | 1236 |
| `upgrade` | 9570 |
| `controls` | 15667 |
| `snapshot` | 3779 |
| `pane` | 9706 |
| `playground` | 46991 |
| `html` | 1839 |
| `diagnose` | 556 |
| `control` | 8917 |
| `output` | 1616 |
| `item-host` | 717 |
| `view-code` | 1415 |
| `view-table` | 242 |
| `view-tree` | 947 |
| `view-tags` | 2134 |
| `view-goals` | 692 |
| `view-diagnostics` | 780 |
| `view-verdicts` | 490 |
| `view-graph` | 3288 |
| `view-svg` | 928 |
| `view-frame` | 3306 |
| `site-view` | 711 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2507 |
| `items` | 10572 |
| `highlighter` | 20680 |
| `catalogue-check` | 872 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1471 |
| `editor-plain` | 3537 |
| `editor-lines` | 757 |
| `editor-basic` | 101933 |
| `editor-lsp` | 7654 |
| `lsp-editor` | 352 |
| `editor-capable` | 963 |
| `editor-refactor` | 1427 |
| `degradations` | 224 |
| `lsp` | 7814 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2590 |
| `bands` | 1139 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 784 |
| `notes` | 2637 |
| `notes-editor` | 1856 |
| `notes-lines` | 1204 |
| `editor-markers` | 2700 |
| `diff` | 1545 |
| `compare` | 1824 |
| `follow` | 480 |
| `follow-editor` | 112 |
| `cells` | 743 |
| `remote` | 570 |
| `autorun` | 517 |
| `input` | 1135 |
| `argv` | 413 |
| `input-live` | 856 |
| `steps` | 1905 |
| `stepper` | 1102 |
| `stepper-lines` | 692 |
| `input-line` | 1088 |
| `input-fields` | 1032 |
| `control-copy` | 1112 |
| `control-download` | 1357 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 251 |
| `examples` | 335 |
| `storage-codec` | 1603 |
| `stored` | 862 |
| `share` | 489 |
| `session` | 1425 |
| `session-chip` | 503 |
| `markdown` | 16455 |
| `editor-vim` | 35721 |
| `engine` | 12744 |
| `launch-remote` | 2440 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 13743 |
| `highlight` | 36336 |
| `highlight-build` | 54316 |
| `items-api` | 7570 |
| `highlight-sheet` | 3566 |
| `loader` | 2258 |
| `embed` | 12806 |
| `embed-frame` | 5625 |
| `embed-page` | 4830 |
