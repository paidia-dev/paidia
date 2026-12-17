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
| `below-fold` | 13059 | 186618 | 28551 | – | 228228 |
| `upgrade` | 22591 | 178793 | 28551 | – | 229935 |
| `run` | 76293 | – | 12764 | – | 89057 |
| `parts` | 78329 | – | 12764 | – | 91093 |
| `readonly-none` | 78329 | – | 12764 | 139171 | 230264 |
| `plain` | 81047 | – | 12764 | – | 93811 |
| `basic` | 199677 | – | 12764 | – | 212441 |
| `full` | 199677 | – | 28551 | – | 228228 |
| `headless` | – | – | – | – | – |
| `embed` | 212710 | – | 14783 | – | 227493 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13059 |
| `static-sheet` | 1169 |
| `upgrade` | 9532 |
| `controls` | 15255 |
| `snapshot` | 3716 |
| `pane` | 9643 |
| `playground` | 46245 |
| `html` | 1836 |
| `diagnose` | 554 |
| `control` | 8816 |
| `output` | 1620 |
| `item-host` | 678 |
| `view-code` | 1292 |
| `view-table` | 244 |
| `view-tree` | 937 |
| `view-diagnostics` | 763 |
| `view-verdicts` | 493 |
| `view-graph` | 3281 |
| `view-svg` | 925 |
| `view-frame` | 3320 |
| `site-view` | 710 |
| `remote-notice` | 795 |
| `pane-toolbar` | 2463 |
| `items` | 10523 |
| `highlighter` | 20754 |
| `catalogue-check` | 876 |
| `highlight-translate` | 17843 |
| `editor-keys` | 1444 |
| `editor-plain` | 3310 |
| `editor-lines` | 743 |
| `editor-basic` | 102022 |
| `editor-lsp` | 7686 |
| `lsp-editor` | 350 |
| `editor-capable` | 965 |
| `editor-refactor` | 1430 |
| `degradations` | 225 |
| `lsp` | 7869 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2572 |
| `bands` | 1143 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `marks-editor` | 774 |
| `editor-markers` | 2715 |
| `diff` | 1547 |
| `compare` | 1834 |
| `cells` | 743 |
| `remote` | 566 |
| `autorun` | 269 |
| `input` | 1132 |
| `argv` | 407 |
| `input-live` | 808 |
| `steps` | 1711 |
| `input-line` | 1089 |
| `input-fields` | 1037 |
| `control-copy` | 1111 |
| `control-download` | 1359 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 340 |
| `storage-codec` | 1597 |
| `stored` | 863 |
| `share` | 490 |
| `session` | 1429 |
| `session-chip` | 500 |
| `markdown` | 16478 |
| `editor-vim` | 35904 |
| `engine` | 12764 |
| `launch-remote` | 2428 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14684 |
| `index` | 13778 |
| `highlight` | 36409 |
| `highlight-build` | 54464 |
| `items-api` | 7502 |
| `highlight-sheet` | 3529 |
| `loader` | 2259 |
| `embed` | 11984 |
