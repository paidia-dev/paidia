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
| `below-fold` | 11916 | 191229 | 15426 | – | 218571 |
| `upgrade` | 20851 | 183997 | 15426 | – | 220274 |
| `run` | 79730 | – | 0 | – | 79730 |
| `parts` | 81776 | – | 0 | – | 81776 |
| `readonly-none` | 81776 | – | 0 | 138841 | 220617 |
| `plain` | 83533 | – | 0 | – | 83533 |
| `basic` | 203145 | – | 0 | – | 203145 |
| `full` | 203145 | – | 15426 | – | 218571 |
| `headless` | – | – | – | – | – |
| `embed` | 212964 | – | 1836 | – | 214800 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11916 |
| `static-sheet` | 1169 |
| `upgrade` | 8935 |
| `controls` | 14242 |
| `snapshot` | 4076 |
| `pane` | 8891 |
| `playground` | 48163 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8450 |
| `output` | 1597 |
| `item-host` | 712 |
| `view-code` | 1384 |
| `view-table` | 237 |
| `view-tree` | 831 |
| `view-diagnostics` | 769 |
| `view-verdicts` | 483 |
| `view-graph` | 3197 |
| `view-svg` | 924 |
| `view-frame` | 2356 |
| `site-view` | 710 |
| `remote-notice` | 789 |
| `pane-toolbar` | 2214 |
| `items` | 6781 |
| `highlighter` | 20815 |
| `catalogue-check` | 867 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1445 |
| `editor-plain` | 2358 |
| `editor-basic` | 101991 |
| `editor-lsp` | 7708 |
| `lsp-editor` | 407 |
| `editor-capable` | 964 |
| `editor-refactor` | 1429 |
| `degradations` | 228 |
| `lsp` | 7311 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2640 |
| `bands` | 1141 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 824 |
| `editor-markers` | 2714 |
| `diff` | 917 |
| `compare` | 1817 |
| `cells` | 687 |
| `remote` | 568 |
| `autorun` | 257 |
| `input` | 1073 |
| `argv` | 388 |
| `input-fields` | 966 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 330 |
| `storage-codec` | 1578 |
| `stored` | 868 |
| `share` | 469 |
| `markdown` | 16478 |
| `editor-vim` | 35939 |
| `launch-remote` | 2308 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12660 |
| `highlight` | 35640 |
| `highlight-build` | 53697 |
| `items-api` | 6666 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9819 |
