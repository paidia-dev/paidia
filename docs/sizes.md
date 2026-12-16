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
| `below-fold` | 11915 | 190435 | 15425 | – | 217775 |
| `upgrade` | 20729 | 183329 | 15425 | – | 219483 |
| `run` | 78842 | – | 0 | – | 78842 |
| `parts` | 80883 | – | 0 | – | 80883 |
| `readonly-none` | 80883 | – | 0 | 138933 | 219816 |
| `plain` | 82644 | – | 0 | – | 82644 |
| `basic` | 202350 | – | 0 | – | 202350 |
| `full` | 202350 | – | 15425 | – | 217775 |
| `headless` | – | – | – | – | – |
| `embed` | 212135 | – | 1836 | – | 213971 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11915 |
| `static-sheet` | 1169 |
| `upgrade` | 8814 |
| `controls` | 14242 |
| `snapshot` | 3949 |
| `pane` | 8903 |
| `playground` | 47391 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8462 |
| `output` | 1610 |
| `item-host` | 740 |
| `view-code` | 1372 |
| `view-table` | 242 |
| `view-tree` | 838 |
| `view-diagnostics` | 772 |
| `view-verdicts` | 497 |
| `view-graph` | 3198 |
| `view-svg` | 925 |
| `view-frame` | 2377 |
| `site-view` | 714 |
| `remote-notice` | 796 |
| `pane-toolbar` | 2220 |
| `items` | 6789 |
| `highlighter` | 20815 |
| `catalogue-check` | 867 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1445 |
| `editor-plain` | 2357 |
| `editor-basic` | 102084 |
| `editor-lsp` | 7705 |
| `lsp-editor` | 407 |
| `editor-capable` | 964 |
| `editor-refactor` | 1430 |
| `degradations` | 231 |
| `lsp` | 7313 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2631 |
| `bands` | 1146 |
| `marks-sheet` | 861 |
| `diff-host` | 334 |
| `marks-editor` | 829 |
| `editor-markers` | 2718 |
| `diff` | 917 |
| `compare` | 1835 |
| `cells` | 681 |
| `remote` | 565 |
| `autorun` | 260 |
| `input` | 1080 |
| `argv` | 386 |
| `input-fields` | 978 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 333 |
| `storage-codec` | 1578 |
| `stored` | 863 |
| `share` | 475 |
| `markdown` | 16478 |
| `editor-vim` | 35929 |
| `launch-remote` | 2306 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12663 |
| `highlight` | 35515 |
| `highlight-build` | 53572 |
| `items-api` | 6535 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9785 |
