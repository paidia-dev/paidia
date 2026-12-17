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
| `below-fold` | 13060 | 185467 | 28348 | – | 226875 |
| `upgrade` | 22043 | 178185 | 28348 | – | 228576 |
| `run` | 75168 | – | 12778 | – | 87946 |
| `parts` | 77201 | – | 12778 | – | 89979 |
| `readonly-none` | 77201 | – | 12778 | 138929 | 228908 |
| `plain` | 79922 | – | 12778 | – | 92700 |
| `basic` | 198527 | – | 12778 | – | 211305 |
| `full` | 198527 | – | 28348 | – | 226875 |
| `headless` | – | – | – | – | – |
| `embed` | 211316 | – | 14790 | – | 226106 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13060 |
| `static-sheet` | 1169 |
| `upgrade` | 8983 |
| `controls` | 15286 |
| `snapshot` | 3171 |
| `pane` | 9645 |
| `playground` | 45094 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8812 |
| `output` | 1619 |
| `item-host` | 659 |
| `view-code` | 1290 |
| `view-table` | 235 |
| `view-tree` | 942 |
| `view-diagnostics` | 776 |
| `view-verdicts` | 487 |
| `view-graph` | 3292 |
| `view-svg` | 924 |
| `view-frame` | 3330 |
| `site-view` | 711 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2449 |
| `items` | 9964 |
| `highlighter` | 20754 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1440 |
| `editor-plain` | 3314 |
| `editor-lines` | 745 |
| `editor-basic` | 102001 |
| `editor-lsp` | 7664 |
| `lsp-editor` | 353 |
| `editor-capable` | 965 |
| `editor-refactor` | 1430 |
| `degradations` | 230 |
| `lsp` | 7671 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2577 |
| `bands` | 1135 |
| `marks-sheet` | 854 |
| `diff-host` | 334 |
| `marks-editor` | 770 |
| `editor-markers` | 2711 |
| `diff` | 1495 |
| `compare` | 1816 |
| `cells` | 744 |
| `remote` | 569 |
| `autorun` | 263 |
| `input` | 1135 |
| `argv` | 409 |
| `input-live` | 807 |
| `input-line` | 1085 |
| `input-fields` | 1027 |
| `control-copy` | 1050 |
| `control-download` | 1359 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 335 |
| `storage-codec` | 1597 |
| `stored` | 863 |
| `share` | 491 |
| `session` | 1428 |
| `session-chip` | 497 |
| `markdown` | 16478 |
| `editor-vim` | 35911 |
| `engine` | 12778 |
| `launch-remote` | 2428 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 13779 |
| `highlight` | 35868 |
| `highlight-build` | 53924 |
| `items-api` | 6899 |
| `highlight-sheet` | 3529 |
| `loader` | 2259 |
| `embed` | 11853 |
