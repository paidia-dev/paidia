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
| `below-fold` | 12039 | 185754 | 15523 | – | 213316 |
| `upgrade` | 20871 | 178609 | 15523 | – | 215003 |
| `run` | 78705 | – | 0 | – | 78705 |
| `parts` | 80754 | – | 0 | – | 80754 |
| `readonly-none` | 80754 | – | 0 | 134611 | 215365 |
| `plain` | 81960 | – | 0 | – | 81960 |
| `basic` | 197793 | – | 0 | – | 197793 |
| `full` | 197793 | – | 15523 | – | 213316 |
| `headless` | – | – | – | – | – |
| `embed` | 207380 | – | 1787 | – | 209167 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12039 |
| `static-sheet` | 1169 |
| `upgrade` | 8832 |
| `controls` | 14222 |
| `snapshot` | 3828 |
| `pane` | 8862 |
| `playground` | 47426 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8465 |
| `output` | 1581 |
| `item-host` | 709 |
| `view-code` | 1334 |
| `view-table` | 243 |
| `view-tree` | 830 |
| `view-diagnostics` | 773 |
| `view-verdicts` | 497 |
| `view-graph` | 3196 |
| `view-svg` | 925 |
| `view-frame` | 2364 |
| `site-view` | 763 |
| `remote-notice` | 794 |
| `pane-toolbar` | 2248 |
| `items` | 6907 |
| `highlighter` | 17445 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17872 |
| `editor-keys` | 897 |
| `editor-plain` | 2358 |
| `editor-basic` | 100862 |
| `editor-lsp` | 7742 |
| `lsp-editor` | 455 |
| `editor-capable` | 960 |
| `editor-refactor` | 1430 |
| `degradations` | 227 |
| `lsp` | 7326 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2646 |
| `bands` | 1144 |
| `marks-sheet` | 861 |
| `diff-host` | 334 |
| `marks-editor` | 861 |
| `editor-markers` | 2717 |
| `diff` | 962 |
| `compare` | 1838 |
| `cells` | 618 |
| `remote` | 566 |
| `autorun` | 247 |
| `input` | 1142 |
| `argv` | 388 |
| `input-fields` | 984 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 321 |
| `storage-codec` | 1529 |
| `stored` | 823 |
| `share` | 469 |
| `markdown` | 10556 |
| `editor-vim` | 35914 |
| `launch-remote` | 2306 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14421 |
| `index` | 14737 |
| `highlight` | 32280 |
| `highlight-build` | 50361 |
| `items-api` | 6406 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9587 |
