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
| `below-fold` | 13961 | 189150 | 28423 | – | 231534 |
| `upgrade` | 23555 | 181260 | 28423 | – | 233238 |
| `run` | 79891 | – | 12716 | – | 92607 |
| `parts` | 81954 | – | 12716 | – | 94670 |
| `readonly-none` | 81954 | – | 12716 | 138927 | 233597 |
| `plain` | 84892 | – | 12716 | – | 97608 |
| `basic` | 203111 | – | 12716 | – | 215827 |
| `full` | 203111 | – | 28423 | – | 231534 |
| `headless` | – | – | – | – | – |
| `embed` | 216643 | – | 14717 | – | 231360 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13961 |
| `static-sheet` | 1260 |
| `upgrade` | 9594 |
| `controls` | 16604 |
| `snapshot` | 3786 |
| `pane` | 10001 |
| `playground` | 47582 |
| `html` | 1839 |
| `diagnose` | 555 |
| `control` | 8994 |
| `output` | 1613 |
| `item-host` | 710 |
| `view-code` | 1415 |
| `view-rare` | 1269 |
| `view-tags` | 2135 |
| `view-goals` | 739 |
| `view-diagnostics` | 791 |
| `view-graph` | 3208 |
| `view-svg` | 923 |
| `view-frame` | 3305 |
| `site-view` | 712 |
| `remote-notice` | 812 |
| `pane-toolbar` | 2514 |
| `items` | 10578 |
| `highlighter` | 20668 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1471 |
| `editor-plain` | 3530 |
| `editor-lines` | 762 |
| `editor-basic` | 101917 |
| `editor-lsp` | 7651 |
| `lsp-editor` | 352 |
| `editor-capable` | 964 |
| `editor-refactor` | 1422 |
| `degradations` | 229 |
| `lsp` | 7822 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2598 |
| `bands` | 1142 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `marks-editor` | 781 |
| `notes` | 2437 |
| `notes-editor` | 1857 |
| `notes-lines` | 1201 |
| `files-region` | 928 |
| `editor-markers` | 2699 |
| `diff` | 1574 |
| `compare` | 1830 |
| `follow` | 486 |
| `follow-editor` | 112 |
| `cells` | 751 |
| `remote` | 572 |
| `autorun` | 284 |
| `input` | 891 |
| `argv` | 186 |
| `input-live` | 837 |
| `steps` | 2419 |
| `stepper` | 1097 |
| `stepper-lines` | 693 |
| `input-line` | 1086 |
| `input-fields` | 1025 |
| `control-copy` | 1141 |
| `control-download` | 1356 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 277 |
| `examples` | 326 |
| `storage-codec` | 1603 |
| `stored` | 865 |
| `share` | 490 |
| `session` | 1453 |
| `session-chip` | 502 |
| `markdown` | 16455 |
| `editor-vim` | 35741 |
| `engine` | 12716 |
| `launch-remote` | 2463 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14689 |
| `highlight` | 37223 |
| `highlight-build` | 55204 |
| `items-api` | 7615 |
| `highlight-sheet` | 3629 |
| `loader` | 2258 |
| `embed` | 12590 |
| `embed-frame` | 5637 |
| `embed-page` | 4980 |
