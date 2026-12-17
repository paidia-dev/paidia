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
| `below-fold` | 13071 | 186642 | 28584 | – | 228297 |
| `upgrade` | 22598 | 178817 | 28584 | – | 229999 |
| `run` | 76370 | – | 12783 | – | 89153 |
| `parts` | 78417 | – | 12783 | – | 91200 |
| `readonly-none` | 78417 | – | 12783 | 139144 | 230344 |
| `plain` | 81124 | – | 12783 | – | 93907 |
| `basic` | 199713 | – | 12783 | – | 212496 |
| `full` | 199713 | – | 28584 | – | 228297 |
| `headless` | – | – | – | – | – |
| `embed` | 212659 | – | 14794 | – | 227453 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13071 |
| `static-sheet` | 1169 |
| `upgrade` | 9527 |
| `controls` | 15255 |
| `snapshot` | 3716 |
| `pane` | 9640 |
| `playground` | 46313 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8822 |
| `output` | 1613 |
| `item-host` | 673 |
| `view-code` | 1292 |
| `view-table` | 239 |
| `view-tree` | 950 |
| `view-diagnostics` | 767 |
| `view-verdicts` | 493 |
| `view-graph` | 3290 |
| `view-svg` | 925 |
| `view-frame` | 3319 |
| `site-view` | 710 |
| `remote-notice` | 795 |
| `pane-toolbar` | 2487 |
| `items` | 10511 |
| `highlighter` | 20754 |
| `catalogue-check` | 876 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1444 |
| `editor-plain` | 3310 |
| `editor-lines` | 742 |
| `editor-basic` | 101981 |
| `editor-lsp` | 7698 |
| `lsp-editor` | 355 |
| `editor-capable` | 964 |
| `editor-refactor` | 1427 |
| `degradations` | 224 |
| `lsp` | 7866 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2573 |
| `bands` | 1146 |
| `marks-sheet` | 861 |
| `diff-host` | 334 |
| `marks-editor` | 772 |
| `editor-markers` | 2712 |
| `diff` | 1544 |
| `compare` | 1836 |
| `cells` | 745 |
| `remote` | 567 |
| `autorun` | 257 |
| `input` | 1138 |
| `argv` | 411 |
| `input-live` | 809 |
| `steps` | 1713 |
| `input-line` | 1088 |
| `input-fields` | 1036 |
| `control-copy` | 1111 |
| `control-download` | 1359 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 338 |
| `storage-codec` | 1597 |
| `stored` | 867 |
| `share` | 491 |
| `session` | 1429 |
| `session-chip` | 497 |
| `markdown` | 16478 |
| `editor-vim` | 35917 |
| `engine` | 12783 |
| `launch-remote` | 2431 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 13788 |
| `highlight` | 36409 |
| `highlight-build` | 54464 |
| `items-api` | 7502 |
| `highlight-sheet` | 3529 |
| `loader` | 2259 |
| `embed` | 11997 |
