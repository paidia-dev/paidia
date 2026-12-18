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
| `below-fold` | 13980 | 188775 | 28423 | – | 231178 |
| `upgrade` | 23576 | 180884 | 28423 | – | 232883 |
| `run` | 79483 | – | 12713 | – | 92196 |
| `parts` | 81547 | – | 12713 | – | 94260 |
| `readonly-none` | 81547 | – | 12713 | 138982 | 233242 |
| `plain` | 84486 | – | 12713 | – | 97199 |
| `basic` | 202755 | – | 12713 | – | 215468 |
| `full` | 202755 | – | 28423 | – | 231178 |
| `headless` | – | – | – | – | – |
| `embed` | 216392 | – | 14728 | – | 231120 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13980 |
| `static-sheet` | 1236 |
| `upgrade` | 9596 |
| `controls` | 16573 |
| `snapshot` | 3787 |
| `pane` | 9705 |
| `playground` | 47488 |
| `html` | 1839 |
| `diagnose` | 555 |
| `control` | 8928 |
| `output` | 1624 |
| `item-host` | 716 |
| `view-code` | 1415 |
| `view-rare` | 1273 |
| `view-tags` | 2131 |
| `view-goals` | 693 |
| `view-diagnostics` | 795 |
| `view-graph` | 3239 |
| `view-svg` | 924 |
| `view-frame` | 3308 |
| `site-view` | 711 |
| `remote-notice` | 815 |
| `pane-toolbar` | 2510 |
| `items` | 10587 |
| `highlighter` | 20668 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1469 |
| `editor-plain` | 3534 |
| `editor-lines` | 756 |
| `editor-basic` | 101971 |
| `editor-lsp` | 7648 |
| `lsp-editor` | 353 |
| `editor-capable` | 964 |
| `editor-refactor` | 1428 |
| `degradations` | 225 |
| `lsp` | 7827 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2591 |
| `bands` | 1143 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 789 |
| `notes` | 2412 |
| `notes-editor` | 1857 |
| `notes-lines` | 1196 |
| `editor-markers` | 2713 |
| `diff` | 1550 |
| `compare` | 1827 |
| `follow` | 481 |
| `follow-editor` | 113 |
| `cells` | 747 |
| `remote` | 572 |
| `autorun` | 289 |
| `input` | 891 |
| `argv` | 189 |
| `input-live` | 859 |
| `steps` | 2419 |
| `stepper` | 1097 |
| `stepper-lines` | 692 |
| `input-line` | 1089 |
| `input-fields` | 1029 |
| `control-copy` | 1118 |
| `control-download` | 1356 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 277 |
| `examples` | 337 |
| `storage-codec` | 1603 |
| `stored` | 867 |
| `share` | 492 |
| `session` | 1444 |
| `session-chip` | 499 |
| `markdown` | 16455 |
| `editor-vim` | 35752 |
| `engine` | 12713 |
| `launch-remote` | 2423 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14707 |
| `highlight` | 37225 |
| `highlight-build` | 55205 |
| `items-api` | 7589 |
| `highlight-sheet` | 3575 |
| `loader` | 2258 |
| `embed` | 12521 |
| `embed-frame` | 5632 |
| `embed-page` | 4971 |
