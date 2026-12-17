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
| `below-fold` | 13005 | 194642 | 15425 | – | 223072 |
| `upgrade` | 21985 | 187366 | 15425 | – | 224776 |
| `run` | 84133 | – | 0 | – | 84133 |
| `parts` | 86179 | – | 0 | – | 86179 |
| `readonly-none` | 86179 | – | 0 | 138939 | 225118 |
| `plain` | 87935 | – | 0 | – | 87935 |
| `basic` | 207647 | – | 0 | – | 207647 |
| `full` | 207647 | – | 15425 | – | 223072 |
| `headless` | – | – | – | – | – |
| `embed` | 218120 | – | 1836 | – | 219956 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13005 |
| `static-sheet` | 1169 |
| `upgrade` | 8980 |
| `controls` | 15131 |
| `snapshot` | 3138 |
| `pane` | 9702 |
| `playground` | 54001 |
| `html` | 1836 |
| `diagnose` | 555 |
| `control` | 8743 |
| `output` | 1677 |
| `item-host` | 716 |
| `view-code` | 1337 |
| `view-table` | 237 |
| `view-tree` | 934 |
| `view-diagnostics` | 764 |
| `view-verdicts` | 493 |
| `view-graph` | 3336 |
| `view-svg` | 925 |
| `view-frame` | 2469 |
| `site-view` | 711 |
| `remote-notice` | 790 |
| `pane-toolbar` | 2385 |
| `items` | 9965 |
| `highlighter` | 20831 |
| `catalogue-check` | 873 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1443 |
| `editor-plain` | 2359 |
| `editor-basic` | 102076 |
| `editor-lsp` | 7705 |
| `lsp-editor` | 414 |
| `editor-capable` | 961 |
| `editor-refactor` | 1428 |
| `degradations` | 225 |
| `lsp` | 7306 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2627 |
| `bands` | 1141 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `marks-editor` | 821 |
| `editor-markers` | 2717 |
| `diff` | 1495 |
| `compare` | 1827 |
| `cells` | 745 |
| `remote` | 564 |
| `autorun` | 256 |
| `input` | 1113 |
| `argv` | 386 |
| `input-live` | 812 |
| `input-line` | 1091 |
| `input-fields` | 1039 |
| `control-copy` | 1249 |
| `control-download` | 1553 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 329 |
| `storage-codec` | 1597 |
| `stored` | 860 |
| `share` | 495 |
| `session` | 1439 |
| `session-chip` | 498 |
| `markdown` | 16478 |
| `editor-vim` | 35879 |
| `launch-remote` | 2409 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 13772 |
| `highlight` | 35815 |
| `highlight-build` | 53872 |
| `items-api` | 6921 |
| `highlight-sheet` | 3529 |
| `loader` | 1757 |
| `embed` | 10473 |
