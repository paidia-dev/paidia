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
| `below-fold` | 11922 | 191850 | 15428 | – | 219200 |
| `upgrade` | 20859 | 184619 | 15428 | – | 220906 |
| `run` | 80348 | – | 0 | – | 80348 |
| `parts` | 82375 | – | 0 | – | 82375 |
| `readonly-none` | 82375 | – | 0 | 138852 | 221227 |
| `plain` | 84147 | – | 0 | – | 84147 |
| `basic` | 203772 | – | 0 | – | 203772 |
| `full` | 203772 | – | 15428 | – | 219200 |
| `headless` | – | – | – | – | – |
| `embed` | 213907 | – | 1836 | – | 215743 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11922 |
| `static-sheet` | 1169 |
| `upgrade` | 8937 |
| `controls` | 14502 |
| `snapshot` | 4076 |
| `pane` | 9112 |
| `playground` | 48316 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8545 |
| `output` | 1597 |
| `item-host` | 704 |
| `view-code` | 1372 |
| `view-table` | 233 |
| `view-tree` | 830 |
| `view-diagnostics` | 764 |
| `view-verdicts` | 489 |
| `view-graph` | 3196 |
| `view-svg` | 924 |
| `view-frame` | 2356 |
| `site-view` | 712 |
| `remote-notice` | 790 |
| `pane-toolbar` | 2206 |
| `items` | 6766 |
| `highlighter` | 20815 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1441 |
| `editor-plain` | 2358 |
| `editor-basic` | 102004 |
| `editor-lsp` | 7708 |
| `lsp-editor` | 408 |
| `editor-capable` | 963 |
| `editor-refactor` | 1434 |
| `degradations` | 230 |
| `lsp` | 7312 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2641 |
| `bands` | 1140 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `marks-editor` | 828 |
| `editor-markers` | 2721 |
| `diff` | 914 |
| `compare` | 1825 |
| `cells` | 738 |
| `remote` | 565 |
| `autorun` | 268 |
| `input` | 1082 |
| `argv` | 386 |
| `input-live` | 807 |
| `input-line` | 892 |
| `input-fields` | 1032 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 335 |
| `storage-codec` | 1578 |
| `stored` | 864 |
| `share` | 472 |
| `session` | 1424 |
| `session-chip` | 496 |
| `markdown` | 16478 |
| `editor-vim` | 35916 |
| `launch-remote` | 2299 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12668 |
| `highlight` | 35638 |
| `highlight-build` | 53692 |
| `items-api` | 6666 |
| `highlight-sheet` | 3495 |
| `loader` | 1636 |
| `embed` | 10135 |
