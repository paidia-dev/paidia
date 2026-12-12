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
| `below-fold` | 11779 | 184713 | 15459 | – | 211951 |
| `upgrade` | 21091 | 177567 | 15459 | – | 214117 |
| `run` | 76757 | – | 0 | – | 76757 |
| `parts` | 78535 | – | 0 | – | 78535 |
| `readonly-none` | 78535 | – | 0 | 135194 | 213729 |
| `plain` | 78912 | – | 0 | – | 78912 |
| `basic` | 196492 | – | 0 | – | 196492 |
| `full` | 196492 | – | 15459 | – | 211951 |
| `headless` | – | – | – | – | – |
| `embed` | 205853 | – | 1787 | – | 207640 |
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
| `pane` | 8141 |
| `playground` | 46575 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8320 |
| `output` | 1354 |
| `item-host` | 587 |
| `view-code` | 1336 |
| `view-table` | 239 |
| `view-tree` | 720 |
| `view-diagnostics` | 782 |
| `view-verdicts` | 341 |
| `view-graph` | 2829 |
| `view-svg` | 886 |
| `view-frame` | 2284 |
| `site-view` | 1097 |
| `remote-notice` | 466 |
| `pane-toolbar` | 2008 |
| `items` | 6654 |
| `highlighter` | 17463 |
| `catalogue-check` | 860 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2155 |
| `editor-basic` | 102388 |
| `editor-lsp` | 7833 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1429 |
| `degradations` | 318 |
| `lsp` | 7626 |
| `site-features` | 376 |
| `editor-extensions` | 277 |
| `marks` | 2595 |
| `bands` | 1146 |
| `marks-sheet` | 860 |
| `diff-host` | 334 |
| `editor-markers` | 4378 |
| `diff` | 953 |
| `compare` | 1823 |
| `cells` | 719 |
| `remote` | 948 |
| `autorun` | 338 |
| `input` | 1149 |
| `argv` | 382 |
| `input-fields` | 1078 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 177 |
| `control-server` | 226 |
| `examples` | 299 |
| `storage-codec` | 1529 |
| `stored` | 871 |
| `share` | 495 |
| `markdown` | 10556 |
| `editor-vim` | 35987 |
| `launch-remote` | 2307 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11989 |
| `highlight` | 32298 |
| `highlight-build` | 50379 |
| `items-api` | 6389 |
| `highlight-sheet` | 3681 |
| `loader` | 1636 |
| `embed` | 9361 |
