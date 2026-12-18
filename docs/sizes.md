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
| `below-fold` | 13026 | 186934 | 28463 | – | 228423 |
| `upgrade` | 22535 | 179126 | 28463 | – | 230124 |
| `run` | 76616 | – | 12751 | – | 89367 |
| `parts` | 78649 | – | 12751 | – | 91400 |
| `readonly-none` | 78649 | – | 12751 | 139056 | 230456 |
| `plain` | 81366 | – | 12751 | – | 94117 |
| `basic` | 199960 | – | 12751 | – | 212711 |
| `full` | 199960 | – | 28463 | – | 228423 |
| `headless` | – | – | – | – | – |
| `embed` | 212791 | – | 14758 | – | 227549 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13026 |
| `static-sheet` | 1236 |
| `upgrade` | 9509 |
| `controls` | 15215 |
| `snapshot` | 3720 |
| `pane` | 9667 |
| `playground` | 46573 |
| `html` | 1839 |
| `diagnose` | 556 |
| `control` | 8825 |
| `output` | 1613 |
| `item-host` | 685 |
| `view-code` | 1289 |
| `view-table` | 235 |
| `view-tree` | 946 |
| `view-diagnostics` | 771 |
| `view-verdicts` | 492 |
| `view-graph` | 3281 |
| `view-svg` | 926 |
| `view-frame` | 3317 |
| `site-view` | 711 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2449 |
| `items` | 10504 |
| `highlighter` | 20680 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1441 |
| `editor-plain` | 3309 |
| `editor-lines` | 743 |
| `editor-basic` | 102059 |
| `editor-lsp` | 7652 |
| `lsp-editor` | 351 |
| `editor-capable` | 964 |
| `editor-refactor` | 1424 |
| `degradations` | 230 |
| `lsp` | 7827 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2585 |
| `bands` | 1144 |
| `marks-sheet` | 860 |
| `diff-host` | 334 |
| `marks-editor` | 770 |
| `editor-markers` | 2715 |
| `diff` | 1553 |
| `compare` | 1833 |
| `cells` | 746 |
| `remote` | 574 |
| `autorun` | 519 |
| `input` | 1128 |
| `argv` | 416 |
| `input-live` | 858 |
| `steps` | 1707 |
| `input-line` | 1087 |
| `input-fields` | 1029 |
| `control-copy` | 1115 |
| `control-download` | 1357 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 325 |
| `storage-codec` | 1603 |
| `stored` | 865 |
| `share` | 497 |
| `session` | 1424 |
| `session-chip` | 502 |
| `markdown` | 16455 |
| `editor-vim` | 35743 |
| `engine` | 12751 |
| `launch-remote` | 2425 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 13743 |
| `highlight` | 36281 |
| `highlight-build` | 54263 |
| `items-api` | 7520 |
| `highlight-sheet` | 3541 |
| `loader` | 2258 |
| `embed` | 12078 |
| `embed-frame` | 5625 |
| `embed-page` | 4830 |
