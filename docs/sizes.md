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
| `below-fold` | 11556 | 182020 | 15380 | – | 208956 |
| `upgrade` | 20144 | 175067 | 15380 | – | 210591 |
| `run` | 73879 | – | 0 | – | 73879 |
| `parts` | 75655 | – | 0 | – | 75655 |
| `readonly-none` | 75655 | – | 0 | 135077 | 210732 |
| `plain` | 76030 | – | 0 | – | 76030 |
| `basic` | 193576 | – | 0 | – | 193576 |
| `full` | 193576 | – | 15380 | – | 208956 |
| `headless` | – | – | – | – | – |
| `embed` | 202841 | – | 1749 | – | 204590 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11556 |
| `static-sheet` | 1169 |
| `upgrade` | 8588 |
| `controls` | 13129 |
| `snapshot` | 3836 |
| `pane` | 8095 |
| `playground` | 44796 |
| `html` | 1749 |
| `diagnose` | 561 |
| `control` | 8325 |
| `output` | 1355 |
| `item-host` | 600 |
| `view-code` | 1331 |
| `view-table` | 237 |
| `view-tree` | 704 |
| `view-diagnostics` | 764 |
| `view-verdicts` | 337 |
| `view-graph` | 2818 |
| `view-svg` | 887 |
| `view-frame` | 2272 |
| `site-view` | 1094 |
| `remote-notice` | 460 |
| `pane-toolbar` | 2006 |
| `items` | 6458 |
| `highlighter` | 17467 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2151 |
| `editor-basic` | 102346 |
| `editor-lsp` | 7830 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1430 |
| `degradations` | 311 |
| `lsp` | 7550 |
| `site-features` | 378 |
| `editor-extensions` | 277 |
| `marks` | 2591 |
| `bands` | 1142 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `editor-markers` | 4372 |
| `diff` | 950 |
| `compare` | 1815 |
| `cells` | 695 |
| `remote` | 921 |
| `autorun` | 336 |
| `input` | 1147 |
| `argv` | 381 |
| `input-fields` | 1069 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 313 |
| `storage-codec` | 1529 |
| `stored` | 865 |
| `share` | 487 |
| `markdown` | 10556 |
| `editor-vim` | 35932 |
| `launch-remote` | 2289 |
| `sandbox-network` | 483 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11827 |
| `highlight` | 31969 |
| `highlight-build` | 50048 |
| `items-api` | 6396 |
| `highlight-sheet` | 3681 |
| `loader` | 1508 |
| `embed` | 9265 |
