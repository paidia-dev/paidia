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
| `below-fold` | 14155 | 189370 | 28432 | – | 231957 |
| `upgrade` | 23748 | 181480 | 28432 | – | 233660 |
| `run` | 80259 | – | 12710 | – | 92969 |
| `parts` | 82325 | – | 12710 | – | 95035 |
| `readonly-none` | 82325 | – | 12710 | 138988 | 234023 |
| `plain` | 85264 | – | 12710 | – | 97974 |
| `basic` | 203525 | – | 12710 | – | 216235 |
| `full` | 203525 | – | 28432 | – | 231957 |
| `headless` | – | – | – | – | – |
| `embed` | 217096 | – | 14726 | – | 231822 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 14155 |
| `static-sheet` | 1260 |
| `upgrade` | 9593 |
| `controls` | 16604 |
| `snapshot` | 3786 |
| `pane` | 9994 |
| `playground` | 47766 |
| `html` | 1839 |
| `diagnose` | 555 |
| `control` | 8990 |
| `output` | 1624 |
| `item-host` | 713 |
| `view-code` | 1419 |
| `view-rare` | 1273 |
| `view-tags` | 2133 |
| `view-goals` | 738 |
| `view-diagnostics` | 794 |
| `view-graph` | 3210 |
| `view-svg` | 925 |
| `view-frame` | 3305 |
| `site-view` | 734 |
| `remote-notice` | 813 |
| `pane-toolbar` | 2514 |
| `items` | 10583 |
| `highlighter` | 20668 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1471 |
| `editor-plain` | 3534 |
| `editor-lines` | 760 |
| `editor-basic` | 101963 |
| `editor-lsp` | 7661 |
| `lsp-editor` | 357 |
| `editor-capable` | 958 |
| `editor-refactor` | 1424 |
| `degradations` | 225 |
| `lsp` | 7822 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2600 |
| `bands` | 1142 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `marks-editor` | 785 |
| `notes` | 2428 |
| `notes-editor` | 1855 |
| `notes-lines` | 1203 |
| `files-region` | 929 |
| `editor-markers` | 2711 |
| `diff` | 1577 |
| `compare` | 1816 |
| `follow` | 483 |
| `follow-editor` | 112 |
| `cells` | 745 |
| `remote` | 570 |
| `autorun` | 284 |
| `input` | 893 |
| `argv` | 190 |
| `input-live` | 838 |
| `steps` | 2424 |
| `stepper` | 1097 |
| `stepper-lines` | 691 |
| `input-line` | 1085 |
| `input-fields` | 1026 |
| `control-copy` | 1141 |
| `control-download` | 1356 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 277 |
| `examples` | 327 |
| `storage-codec` | 1603 |
| `stored` | 866 |
| `share` | 491 |
| `session` | 1452 |
| `session-chip` | 494 |
| `markdown` | 16455 |
| `editor-vim` | 35761 |
| `engine` | 12710 |
| `launch-remote` | 2452 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14881 |
| `highlight` | 37223 |
| `highlight-build` | 55204 |
| `items-api` | 7615 |
| `highlight-sheet` | 3629 |
| `loader` | 2258 |
| `embed` | 12585 |
| `embed-frame` | 5637 |
| `embed-page` | 4980 |
