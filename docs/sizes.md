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
| `below-fold` | 11779 | 184995 | 15461 | – | 212235 |
| `upgrade` | 21091 | 177849 | 15461 | – | 214401 |
| `run` | 77037 | – | 0 | – | 77037 |
| `parts` | 78818 | – | 0 | – | 78818 |
| `readonly-none` | 78818 | – | 0 | 135198 | 214016 |
| `plain` | 79188 | – | 0 | – | 79188 |
| `basic` | 196774 | – | 0 | – | 196774 |
| `full` | 196774 | – | 15461 | – | 212235 |
| `headless` | – | – | – | – | – |
| `embed` | 206140 | – | 1787 | – | 207927 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11779 |
| `static-sheet` | 1169 |
| `upgrade` | 9312 |
| `controls` | 14103 |
| `snapshot` | 3828 |
| `pane` | 8136 |
| `playground` | 46860 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8318 |
| `output` | 1353 |
| `item-host` | 595 |
| `view-code` | 1334 |
| `view-table` | 239 |
| `view-tree` | 705 |
| `view-diagnostics` | 767 |
| `view-verdicts` | 333 |
| `view-graph` | 2823 |
| `view-svg` | 887 |
| `view-frame` | 2275 |
| `site-view` | 1094 |
| `remote-notice` | 460 |
| `pane-toolbar` | 2006 |
| `items` | 6651 |
| `highlighter` | 17463 |
| `catalogue-check` | 860 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2151 |
| `editor-basic` | 102390 |
| `editor-lsp` | 7833 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1432 |
| `degradations` | 321 |
| `lsp` | 7628 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2590 |
| `bands` | 1142 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `editor-markers` | 4374 |
| `diff` | 959 |
| `compare` | 1825 |
| `cells` | 713 |
| `remote` | 941 |
| `autorun` | 319 |
| `input` | 1157 |
| `argv` | 370 |
| `input-fields` | 1072 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 177 |
| `control-server` | 226 |
| `examples` | 282 |
| `storage-codec` | 1529 |
| `stored` | 828 |
| `share` | 470 |
| `markdown` | 10556 |
| `editor-vim` | 35939 |
| `launch-remote` | 2302 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11983 |
| `highlight` | 32298 |
| `highlight-build` | 50379 |
| `items-api` | 6389 |
| `highlight-sheet` | 3681 |
| `loader` | 1636 |
| `embed` | 9366 |
