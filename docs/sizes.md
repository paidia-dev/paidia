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
| `below-fold` | 13032 | 188291 | 28487 | – | 229810 |
| `upgrade` | 22609 | 180418 | 28487 | – | 231514 |
| `run` | 78013 | – | 12754 | – | 90767 |
| `parts` | 80058 | – | 12754 | – | 92812 |
| `readonly-none` | 80058 | – | 12754 | 139043 | 231855 |
| `plain` | 83015 | – | 12754 | – | 95769 |
| `basic` | 201323 | – | 12754 | – | 214077 |
| `full` | 201323 | – | 28487 | – | 229810 |
| `headless` | – | – | – | – | – |
| `embed` | 215029 | – | 14774 | – | 229803 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13032 |
| `static-sheet` | 1236 |
| `upgrade` | 9577 |
| `controls` | 15623 |
| `snapshot` | 3779 |
| `pane` | 9685 |
| `playground` | 47056 |
| `html` | 1839 |
| `diagnose` | 556 |
| `control` | 8890 |
| `output` | 1610 |
| `item-host` | 720 |
| `view-code` | 1412 |
| `view-table` | 232 |
| `view-tree` | 939 |
| `view-tags` | 2133 |
| `view-goals` | 692 |
| `view-diagnostics` | 766 |
| `view-verdicts` | 485 |
| `view-graph` | 3276 |
| `view-svg` | 924 |
| `view-frame` | 3326 |
| `site-view` | 713 |
| `remote-notice` | 790 |
| `pane-toolbar` | 2508 |
| `items` | 10568 |
| `highlighter` | 20680 |
| `catalogue-check` | 864 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1469 |
| `editor-plain` | 3533 |
| `editor-lines` | 758 |
| `editor-basic` | 101997 |
| `editor-lsp` | 7672 |
| `lsp-editor` | 359 |
| `editor-capable` | 958 |
| `editor-refactor` | 1428 |
| `degradations` | 227 |
| `lsp` | 7820 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2591 |
| `bands` | 1134 |
| `marks-sheet` | 853 |
| `diff-host` | 334 |
| `marks-editor` | 783 |
| `notes` | 2640 |
| `notes-editor` | 1847 |
| `notes-lines` | 1202 |
| `editor-markers` | 2706 |
| `diff` | 1543 |
| `compare` | 1811 |
| `follow` | 481 |
| `follow-editor` | 113 |
| `cells` | 742 |
| `remote` | 571 |
| `autorun` | 515 |
| `input` | 1124 |
| `argv` | 409 |
| `input-live` | 859 |
| `steps` | 1906 |
| `stepper` | 1103 |
| `stepper-lines` | 695 |
| `input-line` | 1087 |
| `input-fields` | 1028 |
| `control-copy` | 1112 |
| `control-download` | 1357 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 251 |
| `examples` | 339 |
| `storage-codec` | 1603 |
| `stored` | 861 |
| `share` | 487 |
| `session` | 1428 |
| `session-chip` | 495 |
| `markdown` | 16455 |
| `editor-vim` | 35748 |
| `engine` | 12754 |
| `launch-remote` | 2424 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 13755 |
| `highlight` | 36341 |
| `highlight-build` | 54320 |
| `items-api` | 7570 |
| `highlight-sheet` | 3566 |
| `loader` | 2258 |
| `embed` | 12792 |
| `embed-frame` | 5625 |
| `embed-page` | 4830 |
