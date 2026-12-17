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
| `below-fold` | 13015 | 186354 | 28449 | – | 227818 |
| `upgrade` | 22526 | 178546 | 28449 | – | 229521 |
| `run` | 76206 | – | 12745 | – | 88951 |
| `parts` | 78260 | – | 12745 | – | 91005 |
| `readonly-none` | 78260 | – | 12745 | 138867 | 229872 |
| `plain` | 80956 | – | 12745 | – | 93701 |
| `basic` | 199369 | – | 12745 | – | 212114 |
| `full` | 199369 | – | 28449 | – | 227818 |
| `headless` | – | – | – | – | – |
| `embed` | 212420 | – | 14776 | – | 227196 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13015 |
| `static-sheet` | 1212 |
| `upgrade` | 9511 |
| `controls` | 15215 |
| `snapshot` | 3720 |
| `pane` | 9632 |
| `playground` | 46209 |
| `html` | 1839 |
| `diagnose` | 556 |
| `control` | 8815 |
| `output` | 1625 |
| `item-host` | 662 |
| `view-code` | 1289 |
| `view-table` | 243 |
| `view-tree` | 946 |
| `view-diagnostics` | 775 |
| `view-verdicts` | 490 |
| `view-graph` | 3283 |
| `view-svg` | 924 |
| `view-frame` | 3316 |
| `site-view` | 715 |
| `remote-notice` | 795 |
| `pane-toolbar` | 2446 |
| `items` | 10510 |
| `highlighter` | 20680 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1441 |
| `editor-plain` | 3309 |
| `editor-lines` | 735 |
| `editor-basic` | 101878 |
| `editor-lsp` | 7640 |
| `lsp-editor` | 359 |
| `editor-capable` | 964 |
| `editor-refactor` | 1430 |
| `degradations` | 224 |
| `lsp` | 7823 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2574 |
| `bands` | 1142 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `marks-editor` | 767 |
| `editor-markers` | 2717 |
| `diff` | 1547 |
| `compare` | 1834 |
| `cells` | 742 |
| `remote` | 571 |
| `autorun` | 255 |
| `input` | 1135 |
| `argv` | 413 |
| `input-live` | 806 |
| `steps` | 1707 |
| `input-line` | 1088 |
| `input-fields` | 1034 |
| `control-copy` | 1115 |
| `control-download` | 1357 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 333 |
| `storage-codec` | 1603 |
| `stored` | 859 |
| `share` | 493 |
| `session` | 1425 |
| `session-chip` | 504 |
| `markdown` | 16455 |
| `editor-vim` | 35757 |
| `engine` | 12745 |
| `launch-remote` | 2424 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14538 |
| `index` | 13735 |
| `highlight` | 36281 |
| `highlight-build` | 54263 |
| `items-api` | 7520 |
| `highlight-sheet` | 3541 |
| `loader` | 2258 |
| `embed` | 11998 |
