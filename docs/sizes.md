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
| `below-fold` | 11917 | 192653 | 15427 | – | 219997 |
| `upgrade` | 20878 | 185399 | 15427 | – | 221704 |
| `run` | 81118 | – | 0 | – | 81118 |
| `parts` | 83151 | – | 0 | – | 83151 |
| `readonly-none` | 83151 | – | 0 | 138879 | 222030 |
| `plain` | 84916 | – | 0 | – | 84916 |
| `basic` | 204570 | – | 0 | – | 204570 |
| `full` | 204570 | – | 15427 | – | 219997 |
| `headless` | – | – | – | – | – |
| `embed` | 214696 | – | 1836 | – | 216532 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11917 |
| `static-sheet` | 1169 |
| `upgrade` | 8961 |
| `controls` | 14502 |
| `snapshot` | 4086 |
| `pane` | 9077 |
| `playground` | 49116 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8551 |
| `output` | 1596 |
| `item-host` | 701 |
| `view-code` | 1372 |
| `view-table` | 234 |
| `view-tree` | 829 |
| `view-diagnostics` | 764 |
| `view-verdicts` | 489 |
| `view-graph` | 3195 |
| `view-svg` | 924 |
| `view-frame` | 2365 |
| `site-view` | 708 |
| `remote-notice` | 791 |
| `pane-toolbar` | 2240 |
| `items` | 6794 |
| `highlighter` | 20815 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1441 |
| `editor-plain` | 2357 |
| `editor-basic` | 102032 |
| `editor-lsp` | 7706 |
| `lsp-editor` | 408 |
| `editor-capable` | 967 |
| `editor-refactor` | 1431 |
| `degradations` | 227 |
| `lsp` | 7313 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2644 |
| `bands` | 1145 |
| `marks-sheet` | 858 |
| `diff-host` | 334 |
| `marks-editor` | 814 |
| `editor-markers` | 2713 |
| `diff` | 919 |
| `compare` | 1826 |
| `cells` | 749 |
| `remote` | 565 |
| `autorun` | 256 |
| `input` | 1076 |
| `argv` | 388 |
| `input-live` | 807 |
| `input-line` | 886 |
| `input-fields` | 1041 |
| `control-copy` | 282 |
| `control-download` | 1495 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `control-session` | 188 |
| `examples` | 325 |
| `storage-codec` | 1594 |
| `stored` | 865 |
| `share` | 480 |
| `session` | 1439 |
| `session-chip` | 496 |
| `markdown` | 16478 |
| `editor-vim` | 35965 |
| `launch-remote` | 2304 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 12665 |
| `highlight` | 35661 |
| `highlight-build` | 53719 |
| `items-api` | 6672 |
| `highlight-sheet` | 3495 |
| `loader` | 1636 |
| `embed` | 10126 |
