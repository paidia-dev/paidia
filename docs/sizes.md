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
| `below-fold` | 11907 | 190229 | 15410 | – | 217546 |
| `upgrade` | 20713 | 183126 | 15410 | – | 219249 |
| `run` | 78647 | – | 0 | – | 78647 |
| `parts` | 80699 | – | 0 | – | 80699 |
| `readonly-none` | 80699 | – | 0 | 138899 | 219598 |
| `plain` | 82449 | – | 0 | – | 82449 |
| `basic` | 202136 | – | 0 | – | 202136 |
| `full` | 202136 | – | 15410 | – | 217546 |
| `headless` | – | – | – | – | – |
| `embed` | 211927 | – | 1790 | – | 213717 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11907 |
| `static-sheet` | 1169 |
| `upgrade` | 8806 |
| `controls` | 14242 |
| `snapshot` | 3945 |
| `pane` | 8898 |
| `playground` | 47213 |
| `html` | 1790 |
| `diagnose` | 554 |
| `control` | 8464 |
| `output` | 1611 |
| `item-host` | 709 |
| `view-code` | 1373 |
| `view-table` | 243 |
| `view-tree` | 830 |
| `view-diagnostics` | 769 |
| `view-verdicts` | 487 |
| `view-graph` | 3195 |
| `view-svg` | 926 |
| `view-frame` | 2362 |
| `site-view` | 721 |
| `remote-notice` | 791 |
| `pane-toolbar` | 2216 |
| `items` | 6789 |
| `highlighter` | 20815 |
| `catalogue-check` | 867 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1445 |
| `editor-plain` | 2357 |
| `editor-basic` | 102065 |
| `editor-lsp` | 7691 |
| `lsp-editor` | 407 |
| `editor-capable` | 967 |
| `editor-refactor` | 1432 |
| `degradations` | 226 |
| `lsp` | 7312 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2642 |
| `bands` | 1141 |
| `marks-sheet` | 856 |
| `diff-host` | 334 |
| `marks-editor` | 820 |
| `editor-markers` | 2708 |
| `diff` | 917 |
| `compare` | 1834 |
| `cells` | 615 |
| `remote` | 568 |
| `autorun` | 246 |
| `input` | 1080 |
| `argv` | 385 |
| `input-fields` | 968 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 315 |
| `storage-codec` | 1529 |
| `stored` | 827 |
| `share` | 469 |
| `markdown` | 16478 |
| `editor-vim` | 35979 |
| `launch-remote` | 2307 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12651 |
| `highlight` | 35511 |
| `highlight-build` | 53568 |
| `items-api` | 6534 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9791 |
