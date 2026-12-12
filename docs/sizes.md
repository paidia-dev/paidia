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
| `below-fold` | 11781 | 183971 | 15463 | – | 211215 |
| `upgrade` | 20563 | 176825 | 15463 | – | 212851 |
| `run` | 75908 | – | 0 | – | 75908 |
| `parts` | 77681 | – | 0 | – | 77681 |
| `readonly-none` | 77681 | – | 0 | 135307 | 212988 |
| `plain` | 78065 | – | 0 | – | 78065 |
| `basic` | 195752 | – | 0 | – | 195752 |
| `full` | 195752 | – | 15463 | – | 211215 |
| `headless` | – | – | – | – | – |
| `embed` | 205094 | – | 1787 | – | 206881 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 11781 |
| `static-sheet` | 1169 |
| `upgrade` | 8782 |
| `controls` | 13277 |
| `snapshot` | 3828 |
| `pane` | 8132 |
| `playground` | 46569 |
| `html` | 1787 |
| `diagnose` | 551 |
| `control` | 8315 |
| `output` | 1358 |
| `item-host` | 597 |
| `view-code` | 1336 |
| `view-table` | 236 |
| `view-tree` | 706 |
| `view-diagnostics` | 773 |
| `view-verdicts` | 335 |
| `view-graph` | 2827 |
| `view-svg` | 886 |
| `view-frame` | 2279 |
| `site-view` | 1091 |
| `remote-notice` | 460 |
| `pane-toolbar` | 2004 |
| `items` | 6655 |
| `highlighter` | 17463 |
| `catalogue-check` | 862 |
| `highlight-translate` | 17872 |
| `editor-plain` | 2157 |
| `editor-basic` | 102497 |
| `editor-lsp` | 7836 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1427 |
| `degradations` | 318 |
| `lsp` | 7627 |
| `site-features` | 376 |
| `editor-extensions` | 277 |
| `marks` | 2596 |
| `bands` | 1148 |
| `marks-sheet` | 860 |
| `diff-host` | 334 |
| `editor-markers` | 4374 |
| `diff` | 956 |
| `compare` | 1816 |
| `cells` | 717 |
| `remote` | 946 |
| `autorun` | 337 |
| `input` | 1147 |
| `argv` | 383 |
| `input-fields` | 1069 |
| `control-copy` | 295 |
| `control-download` | 1519 |
| `control-pin` | 195 |
| `control-server` | 247 |
| `examples` | 295 |
| `storage-codec` | 1529 |
| `stored` | 872 |
| `share` | 492 |
| `markdown` | 10556 |
| `editor-vim` | 35977 |
| `launch-remote` | 2306 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14217 |
| `index` | 11976 |
| `highlight` | 32298 |
| `highlight-build` | 50378 |
| `items-api` | 6389 |
| `highlight-sheet` | 3681 |
| `loader` | 1636 |
| `embed` | 9342 |
