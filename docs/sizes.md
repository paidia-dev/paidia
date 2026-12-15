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
| `below-fold` | 12257 | 186426 | 15328 | – | 214011 |
| `upgrade` | 21093 | 179281 | 15328 | – | 215702 |
| `run` | 79024 | – | 0 | – | 79024 |
| `parts` | 80808 | – | 0 | – | 80808 |
| `readonly-none` | 80808 | – | 0 | 134987 | 215795 |
| `plain` | 82306 | – | 0 | – | 82306 |
| `basic` | 198683 | – | 0 | – | 198683 |
| `full` | 198683 | – | 15328 | – | 214011 |
| `headless` | – | – | – | – | – |
| `embed` | 208117 | – | 1787 | – | 209904 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12257 |
| `static-sheet` | 1169 |
| `upgrade` | 8836 |
| `controls` | 14222 |
| `snapshot` | 3828 |
| `pane` | 8864 |
| `playground` | 47525 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8211 |
| `output` | 1360 |
| `item-host` | 704 |
| `view-code` | 1334 |
| `view-table` | 242 |
| `view-tree` | 841 |
| `view-diagnostics` | 782 |
| `view-verdicts` | 492 |
| `view-graph` | 3203 |
| `view-svg` | 926 |
| `view-frame` | 2359 |
| `site-view` | 766 |
| `remote-notice` | 795 |
| `pane-toolbar` | 2215 |
| `items` | 6676 |
| `highlighter` | 17445 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17872 |
| `editor-keys` | 897 |
| `editor-plain` | 2385 |
| `editor-basic` | 101433 |
| `editor-lsp` | 7695 |
| `editor-capable` | 965 |
| `editor-refactor` | 1429 |
| `degradations` | 324 |
| `lsp` | 7633 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2596 |
| `bands` | 1145 |
| `marks-sheet` | 860 |
| `diff-host` | 334 |
| `editor-markers` | 4309 |
| `diff` | 962 |
| `compare` | 1837 |
| `cells` | 715 |
| `remote` | 941 |
| `autorun` | 324 |
| `input` | 1155 |
| `argv` | 369 |
| `input-fields` | 985 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 278 |
| `storage-codec` | 1529 |
| `stored` | 830 |
| `share` | 470 |
| `markdown` | 10556 |
| `editor-vim` | 35898 |
| `launch-remote` | 2307 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14421 |
| `index` | 14946 |
| `highlight` | 32280 |
| `highlight-build` | 50361 |
| `items-api` | 6406 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9434 |
