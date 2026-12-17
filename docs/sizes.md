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
| `below-fold` | 11920 | 192915 | 15423 | – | 220258 |
| `upgrade` | 20867 | 185673 | 15423 | – | 221963 |
| `run` | 81339 | – | 0 | – | 81339 |
| `parts` | 83369 | – | 0 | – | 83369 |
| `readonly-none` | 83369 | – | 0 | 138919 | 222288 |
| `plain` | 85133 | – | 0 | – | 85133 |
| `basic` | 204835 | – | 0 | – | 204835 |
| `full` | 204835 | – | 15423 | – | 220258 |
| `headless` | – | – | – | – | – |
| `embed` | 215214 | – | 1836 | – | 217050 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11920 |
| `static-sheet` | 1169 |
| `upgrade` | 8947 |
| `controls` | 14908 |
| `snapshot` | 3115 |
| `pane` | 9705 |
| `playground` | 52392 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8742 |
| `output` | 1568 |
| `item-host` | 702 |
| `view-code` | 1336 |
| `view-table` | 237 |
| `view-tree` | 838 |
| `view-diagnostics` | 771 |
| `view-verdicts` | 490 |
| `view-graph` | 3197 |
| `view-svg` | 926 |
| `view-frame` | 2362 |
| `site-view` | 712 |
| `remote-notice` | 796 |
| `pane-toolbar` | 2352 |
| `items` | 9908 |
| `highlighter` | 20815 |
| `catalogue-check` | 870 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1440 |
| `editor-plain` | 2354 |
| `editor-basic` | 102077 |
| `editor-lsp` | 7699 |
| `lsp-editor` | 409 |
| `editor-capable` | 966 |
| `editor-refactor` | 1429 |
| `degradations` | 226 |
| `lsp` | 7315 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2638 |
| `bands` | 1144 |
| `marks-sheet` | 855 |
| `diff-host` | 334 |
| `marks-editor` | 811 |
| `editor-markers` | 2726 |
| `diff` | 1487 |
| `compare` | 1828 |
| `cells` | 738 |
| `remote` | 571 |
| `autorun` | 248 |
| `input` | 1080 |
| `argv` | 389 |
| `input-live` | 805 |
| `input-line` | 895 |
| `input-fields` | 1040 |
| `control-copy` | 1068 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 337 |
| `storage-codec` | 1594 |
| `stored` | 862 |
| `share` | 470 |
| `session` | 1434 |
| `session-chip` | 498 |
| `markdown` | 16478 |
| `editor-vim` | 35882 |
| `launch-remote` | 2289 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12666 |
| `highlight` | 35649 |
| `highlight-build` | 53705 |
| `items-api` | 6898 |
| `highlight-sheet` | 3529 |
| `loader` | 1736 |
| `embed` | 10379 |
