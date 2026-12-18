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
| `below-fold` | 13968 | 188895 | 28427 | – | 231290 |
| `upgrade` | 23565 | 181004 | 28427 | – | 232996 |
| `run` | 79599 | – | 12714 | – | 92313 |
| `parts` | 81661 | – | 12714 | – | 94375 |
| `readonly-none` | 81661 | – | 12714 | 138977 | 233352 |
| `plain` | 84604 | – | 12714 | – | 97318 |
| `basic` | 202863 | – | 12714 | – | 215577 |
| `full` | 202863 | – | 28427 | – | 231290 |
| `headless` | – | – | – | – | – |
| `embed` | 216427 | – | 14722 | – | 231149 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13968 |
| `static-sheet` | 1236 |
| `upgrade` | 9597 |
| `controls` | 16576 |
| `snapshot` | 3786 |
| `pane` | 9747 |
| `playground` | 47574 |
| `html` | 1839 |
| `diagnose` | 555 |
| `control` | 8965 |
| `output` | 1609 |
| `item-host` | 713 |
| `view-code` | 1412 |
| `view-rare` | 1273 |
| `view-tags` | 2134 |
| `view-goals` | 739 |
| `view-diagnostics` | 803 |
| `view-graph` | 3238 |
| `view-svg` | 926 |
| `view-frame` | 3308 |
| `site-view` | 714 |
| `remote-notice` | 818 |
| `pane-toolbar` | 2521 |
| `items` | 10578 |
| `highlighter` | 20668 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1470 |
| `editor-plain` | 3535 |
| `editor-lines` | 763 |
| `editor-basic` | 101962 |
| `editor-lsp` | 7648 |
| `lsp-editor` | 357 |
| `editor-capable` | 958 |
| `editor-refactor` | 1428 |
| `degradations` | 228 |
| `lsp` | 7826 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2594 |
| `bands` | 1140 |
| `marks-sheet` | 855 |
| `diff-host` | 334 |
| `marks-editor` | 789 |
| `notes` | 2417 |
| `notes-editor` | 1851 |
| `notes-lines` | 1196 |
| `editor-markers` | 2700 |
| `diff` | 1570 |
| `compare` | 1828 |
| `follow` | 476 |
| `follow-editor` | 113 |
| `cells` | 746 |
| `remote` | 571 |
| `autorun` | 282 |
| `input` | 890 |
| `argv` | 184 |
| `input-live` | 842 |
| `steps` | 2421 |
| `stepper` | 1098 |
| `stepper-lines` | 693 |
| `input-line` | 1092 |
| `input-fields` | 1029 |
| `control-copy` | 1141 |
| `control-download` | 1356 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 277 |
| `examples` | 324 |
| `storage-codec` | 1603 |
| `stored` | 864 |
| `share` | 493 |
| `session` | 1451 |
| `session-chip` | 496 |
| `markdown` | 16455 |
| `editor-vim` | 35762 |
| `engine` | 12714 |
| `launch-remote` | 2457 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14695 |
| `highlight` | 37228 |
| `highlight-build` | 55206 |
| `items-api` | 7615 |
| `highlight-sheet` | 3566 |
| `loader` | 2258 |
| `embed` | 12520 |
| `embed-frame` | 5637 |
| `embed-page` | 4980 |
