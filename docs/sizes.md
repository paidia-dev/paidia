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
| `below-fold` | 13056 | 195363 | 15565 | – | 223984 |
| `upgrade` | 22019 | 188101 | 15565 | – | 225685 |
| `run` | 85035 | – | 0 | – | 85035 |
| `parts` | 87074 | – | 0 | – | 87074 |
| `readonly-none` | 87074 | – | 0 | 138949 | 226023 |
| `plain` | 89792 | – | 0 | – | 89792 |
| `basic` | 208419 | – | 0 | – | 208419 |
| `full` | 208419 | – | 15565 | – | 223984 |
| `headless` | – | – | – | – | – |
| `embed` | 220960 | – | 1836 | – | 222796 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13056 |
| `static-sheet` | 1169 |
| `upgrade` | 8963 |
| `controls` | 15257 |
| `snapshot` | 3171 |
| `pane` | 9635 |
| `playground` | 55001 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8722 |
| `output` | 1633 |
| `item-host` | 659 |
| `view-code` | 1299 |
| `view-table` | 242 |
| `view-tree` | 937 |
| `view-diagnostics` | 773 |
| `view-verdicts` | 487 |
| `view-graph` | 3288 |
| `view-svg` | 924 |
| `view-frame` | 2461 |
| `site-view` | 717 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2361 |
| `items` | 9954 |
| `highlighter` | 20754 |
| `catalogue-check` | 868 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1443 |
| `editor-plain` | 3314 |
| `editor-lines` | 741 |
| `editor-basic` | 102023 |
| `editor-lsp` | 7684 |
| `lsp-editor` | 352 |
| `editor-capable` | 969 |
| `editor-refactor` | 1434 |
| `degradations` | 232 |
| `lsp` | 7529 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2572 |
| `bands` | 1147 |
| `marks-sheet` | 860 |
| `diff-host` | 334 |
| `marks-editor` | 772 |
| `editor-markers` | 2714 |
| `diff` | 1481 |
| `compare` | 1833 |
| `cells` | 743 |
| `remote` | 570 |
| `autorun` | 264 |
| `input` | 1124 |
| `argv` | 409 |
| `input-live` | 808 |
| `input-line` | 1093 |
| `input-fields` | 1031 |
| `control-copy` | 1050 |
| `control-download` | 1359 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 323 |
| `storage-codec` | 1597 |
| `stored` | 863 |
| `share` | 490 |
| `session` | 1429 |
| `session-chip` | 496 |
| `markdown` | 16478 |
| `editor-vim` | 35940 |
| `launch-remote` | 2411 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 13780 |
| `highlight` | 35846 |
| `highlight-build` | 53902 |
| `items-api` | 6899 |
| `highlight-sheet` | 3529 |
| `loader` | 2259 |
| `embed` | 11586 |
