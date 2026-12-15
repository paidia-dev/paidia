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
| `below-fold` | 11779 | 185536 | 15341 | – | 212656 |
| `upgrade` | 21089 | 178391 | 15341 | – | 214821 |
| `run` | 77723 | – | 0 | – | 77723 |
| `parts` | 79492 | – | 0 | – | 79492 |
| `readonly-none` | 79492 | – | 0 | 134933 | 214425 |
| `plain` | 81001 | – | 0 | – | 81001 |
| `basic` | 197315 | – | 0 | – | 197315 |
| `full` | 197315 | – | 15341 | – | 212656 |
| `headless` | – | – | – | – | – |
| `embed` | 206742 | – | 1787 | – | 208529 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11779 |
| `static-sheet` | 1169 |
| `upgrade` | 9310 |
| `controls` | 14222 |
| `snapshot` | 3828 |
| `pane` | 8138 |
| `playground` | 47428 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8315 |
| `output` | 1357 |
| `item-host` | 592 |
| `view-code` | 1336 |
| `view-table` | 243 |
| `view-tree` | 701 |
| `view-diagnostics` | 764 |
| `view-verdicts` | 338 |
| `view-graph` | 2820 |
| `view-svg` | 886 |
| `view-frame` | 2278 |
| `site-view` | 1097 |
| `remote-notice` | 457 |
| `pane-toolbar` | 2006 |
| `items` | 6658 |
| `highlighter` | 17445 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17872 |
| `editor-keys` | 897 |
| `editor-plain` | 2381 |
| `editor-basic` | 101366 |
| `editor-lsp` | 7720 |
| `editor-capable` | 971 |
| `editor-refactor` | 1430 |
| `degradations` | 319 |
| `lsp` | 7621 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2597 |
| `bands` | 1146 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `editor-markers` | 4309 |
| `diff` | 959 |
| `compare` | 1817 |
| `cells` | 709 |
| `remote` | 943 |
| `autorun` | 318 |
| `input` | 1150 |
| `argv` | 369 |
| `input-fields` | 1069 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 279 |
| `storage-codec` | 1529 |
| `stored` | 828 |
| `share` | 475 |
| `markdown` | 10556 |
| `editor-vim` | 35902 |
| `launch-remote` | 2306 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11990 |
| `highlight` | 32280 |
| `highlight-build` | 50361 |
| `items-api` | 6389 |
| `highlight-sheet` | 3681 |
| `loader` | 1636 |
| `embed` | 9427 |
