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
| `below-fold` | 11921 | 192993 | 15412 | – | 220326 |
| `upgrade` | 20871 | 185748 | 15412 | – | 222031 |
| `run` | 81428 | – | 0 | – | 81428 |
| `parts` | 83475 | – | 0 | – | 83475 |
| `readonly-none` | 83475 | – | 0 | 138898 | 222373 |
| `plain` | 85227 | – | 0 | – | 85227 |
| `basic` | 204914 | – | 0 | – | 204914 |
| `full` | 204914 | – | 15412 | – | 220326 |
| `headless` | – | – | – | – | – |
| `embed` | 215285 | – | 1836 | – | 217121 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11921 |
| `static-sheet` | 1169 |
| `upgrade` | 8950 |
| `controls` | 14927 |
| `snapshot` | 3115 |
| `pane` | 9721 |
| `playground` | 52445 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8777 |
| `output` | 1576 |
| `item-host` | 705 |
| `view-code` | 1340 |
| `view-table` | 247 |
| `view-tree` | 834 |
| `view-diagnostics` | 776 |
| `view-verdicts` | 494 |
| `view-graph` | 3199 |
| `view-svg` | 925 |
| `view-frame` | 2375 |
| `site-view` | 712 |
| `remote-notice` | 795 |
| `pane-toolbar` | 2370 |
| `items` | 9928 |
| `highlighter` | 20815 |
| `catalogue-check` | 872 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1443 |
| `editor-plain` | 2356 |
| `editor-basic` | 102064 |
| `editor-lsp` | 7692 |
| `lsp-editor` | 406 |
| `editor-capable` | 965 |
| `editor-refactor` | 1430 |
| `degradations` | 225 |
| `lsp` | 7314 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2639 |
| `bands` | 1141 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 825 |
| `editor-markers` | 2712 |
| `diff` | 1488 |
| `compare` | 1832 |
| `cells` | 739 |
| `remote` | 568 |
| `autorun` | 269 |
| `input` | 1080 |
| `argv` | 386 |
| `input-live` | 806 |
| `input-line` | 1091 |
| `input-fields` | 1040 |
| `control-copy` | 1068 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 332 |
| `storage-codec` | 1594 |
| `stored` | 860 |
| `share` | 469 |
| `session` | 1434 |
| `session-chip` | 507 |
| `markdown` | 16478 |
| `editor-vim` | 35950 |
| `launch-remote` | 2294 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12665 |
| `highlight` | 35651 |
| `highlight-build` | 53708 |
| `items-api` | 6898 |
| `highlight-sheet` | 3529 |
| `loader` | 1736 |
| `embed` | 10371 |
