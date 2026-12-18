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
| `below-fold` | 13026 | 187171 | 28485 | – | 228682 |
| `upgrade` | 22606 | 179297 | 28485 | – | 230388 |
| `run` | 77000 | – | 12755 | – | 89755 |
| `parts` | 79042 | – | 12755 | – | 91797 |
| `readonly-none` | 79042 | – | 12755 | 138927 | 230724 |
| `plain` | 81979 | – | 12755 | – | 94734 |
| `basic` | 200197 | – | 12755 | – | 212952 |
| `full` | 200197 | – | 28485 | – | 228682 |
| `headless` | – | – | – | – | – |
| `embed` | 213387 | – | 14777 | – | 228164 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13026 |
| `static-sheet` | 1236 |
| `upgrade` | 9580 |
| `controls` | 15212 |
| `snapshot` | 3779 |
| `pane` | 9692 |
| `playground` | 46935 |
| `html` | 1839 |
| `diagnose` | 556 |
| `control` | 8864 |
| `output` | 1628 |
| `item-host` | 668 |
| `view-code` | 1291 |
| `view-table` | 237 |
| `view-tree` | 951 |
| `view-diagnostics` | 773 |
| `view-verdicts` | 486 |
| `view-graph` | 3271 |
| `view-svg` | 928 |
| `view-frame` | 3309 |
| `site-view` | 712 |
| `remote-notice` | 791 |
| `pane-toolbar` | 2470 |
| `items` | 10574 |
| `highlighter` | 20680 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1443 |
| `editor-plain` | 3536 |
| `editor-lines` | 754 |
| `editor-basic` | 101910 |
| `editor-lsp` | 7671 |
| `lsp-editor` | 354 |
| `editor-capable` | 971 |
| `editor-refactor` | 1428 |
| `degradations` | 229 |
| `lsp` | 7823 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2581 |
| `bands` | 1147 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 768 |
| `notes` | 2636 |
| `notes-editor` | 1847 |
| `notes-lines` | 1205 |
| `editor-markers` | 2693 |
| `diff` | 1542 |
| `compare` | 1832 |
| `cells` | 748 |
| `remote` | 574 |
| `autorun` | 520 |
| `input` | 1129 |
| `argv` | 416 |
| `input-live` | 861 |
| `steps` | 1704 |
| `input-line` | 1089 |
| `input-fields` | 1043 |
| `control-copy` | 1112 |
| `control-download` | 1357 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 321 |
| `storage-codec` | 1603 |
| `stored` | 855 |
| `share` | 492 |
| `session` | 1435 |
| `session-chip` | 499 |
| `markdown` | 16455 |
| `editor-vim` | 35763 |
| `engine` | 12755 |
| `launch-remote` | 2429 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 13743 |
| `highlight` | 36343 |
| `highlight-build` | 54325 |
| `items-api` | 7570 |
| `highlight-sheet` | 3541 |
| `loader` | 2258 |
| `embed` | 12304 |
| `embed-frame` | 5625 |
| `embed-page` | 4830 |
