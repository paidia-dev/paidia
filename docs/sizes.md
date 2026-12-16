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
| `below-fold` | 12028 | 186102 | 15487 | – | 213617 |
| `upgrade` | 20863 | 178957 | 15487 | – | 215307 |
| `run` | 79078 | – | 0 | – | 79078 |
| `parts` | 81113 | – | 0 | – | 81113 |
| `readonly-none` | 81113 | – | 0 | 134539 | 215652 |
| `plain` | 82333 | – | 0 | – | 82333 |
| `basic` | 198130 | – | 0 | – | 198130 |
| `full` | 198130 | – | 15487 | – | 213617 |
| `headless` | – | – | – | – | – |
| `embed` | 207724 | – | 1787 | – | 209511 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 12028 |
| `static-sheet` | 1169 |
| `upgrade` | 8835 |
| `controls` | 14222 |
| `snapshot` | 3828 |
| `pane` | 8848 |
| `playground` | 47824 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8449 |
| `output` | 1574 |
| `item-host` | 706 |
| `view-code` | 1334 |
| `view-table` | 240 |
| `view-tree` | 842 |
| `view-diagnostics` | 772 |
| `view-verdicts` | 500 |
| `view-graph` | 3202 |
| `view-svg` | 931 |
| `view-frame` | 2359 |
| `site-view` | 759 |
| `remote-notice` | 795 |
| `pane-toolbar` | 2224 |
| `items` | 6907 |
| `highlighter` | 17445 |
| `catalogue-check` | 865 |
| `highlight-translate` | 17872 |
| `editor-keys` | 897 |
| `editor-plain` | 2358 |
| `editor-basic` | 100826 |
| `editor-lsp` | 7697 |
| `lsp-editor` | 461 |
| `editor-capable` | 968 |
| `editor-refactor` | 1431 |
| `degradations` | 228 |
| `lsp` | 7329 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2640 |
| `bands` | 1144 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `marks-editor` | 869 |
| `editor-markers` | 2713 |
| `diff` | 956 |
| `compare` | 1833 |
| `cells` | 625 |
| `remote` | 567 |
| `autorun` | 254 |
| `input` | 1140 |
| `argv` | 389 |
| `input-fields` | 981 |
| `control-copy` | 282 |
| `control-download` | 1501 |
| `control-pin` | 192 |
| `control-server` | 248 |
| `examples` | 320 |
| `storage-codec` | 1529 |
| `stored` | 828 |
| `share` | 471 |
| `markdown` | 10556 |
| `editor-vim` | 35937 |
| `launch-remote` | 2306 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14421 |
| `index` | 14721 |
| `highlight` | 32280 |
| `highlight-build` | 50361 |
| `items-api` | 6406 |
| `highlight-sheet` | 3382 |
| `loader` | 1636 |
| `embed` | 9594 |
