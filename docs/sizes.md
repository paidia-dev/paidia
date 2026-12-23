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
| `below-fold` | 16051 | 211461 | 33983 | – | 261495 |
| `upgrade` | 26879 | 202334 | 33983 | – | 263196 |
| `run` | 99998 | – | 17064 | – | 117062 |
| `parts` | 102147 | – | 17064 | – | 119211 |
| `readonly-none` | 102147 | – | 17064 | 144433 | 263644 |
| `plain` | 105269 | – | 17064 | – | 122333 |
| `basic` | 227512 | – | 17064 | – | 244576 |
| `full` | 227512 | – | 33983 | 0 | 261495 |
| `headless` | – | – | – | – | – |
| `embed` | 244173 | – | 19429 | – | 263602 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16051 |
| `static-sheet` | 3079 |
| `upgrade` | 10828 |
| `controls` | 19927 |
| `snapshot` | 5056 |
| `pane` | 12868 |
| `playground` | 60810 |
| `html` | 2145 |
| `diagnose` | 659 |
| `control` | 11459 |
| `tabs` | 2035 |
| `output` | 3786 |
| `item-host` | 908 |
| `view-code` | 1662 |
| `view-rare` | 2371 |
| `view-formula` | 2297 |
| `view-trace` | 1428 |
| `view-long-table` | 1294 |
| `view-tags` | 2154 |
| `view-goals` | 740 |
| `view-diagnostics` | 1402 |
| `view-graph` | 4637 |
| `view-svg` | 1961 |
| `view-image` | 1476 |
| `view-file` | 1363 |
| `view-frame` | 8618 |
| `view-canvas` | 1609 |
| `site-view` | 741 |
| `remote-notice` | 889 |
| `arranged` | 2238 |
| `parts` | 1191 |
| `pane-toolbar` | 3660 |
| `items` | 11796 |
| `highlighter` | 20696 |
| `catalogue-check` | 846 |
| `titles` | 1330 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3790 |
| `editor-lines` | 761 |
| `editor-basic` | 106173 |
| `editor-problems` | 1638 |
| `editor-search` | 5671 |
| `code-link` | 400 |
| `editor-lsp` | 7104 |
| `lsp-editor` | 371 |
| `editor-capable` | 961 |
| `editor-refactor` | 1425 |
| `editor-pointer` | 533 |
| `editor-library` | 895 |
| `degradations` | 228 |
| `lsp` | 9568 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3043 |
| `bands` | 1393 |
| `marks-sheet` | 1104 |
| `diff-host` | 334 |
| `marks-lines` | 1672 |
| `marks-editor` | 846 |
| `notes` | 3378 |
| `notes-editor` | 1781 |
| `notes-button` | 4218 |
| `checks` | 376 |
| `hints` | 675 |
| `files-region` | 931 |
| `editor-markers` | 2882 |
| `diff` | 1789 |
| `compare` | 2136 |
| `follow` | 491 |
| `follow-editor` | 113 |
| `cells` | 744 |
| `remote` | 572 |
| `autorun` | 284 |
| `preload` | 745 |
| `input` | 1168 |
| `argv` | 186 |
| `canvas` | 636 |
| `input-live` | 845 |
| `steps` | 3413 |
| `stepper` | 1097 |
| `stepper-lines` | 676 |
| `input-line` | 1192 |
| `hints-region` | 2380 |
| `input-fields` | 1118 |
| `control-copy` | 1930 |
| `control-download` | 3018 |
| `control-share` | 447 |
| `control-check` | 253 |
| `control-exercise` | 240 |
| `control-expand` | 244 |
| `control-pin` | 266 |
| `control-server` | 326 |
| `control-session` | 188 |
| `control-steps` | 268 |
| `control-history` | 177 |
| `control-undo` | 128 |
| `control-wrap` | 178 |
| `examples` | 353 |
| `storage-codec` | 1603 |
| `stored` | 1535 |
| `share` | 503 |
| `session` | 1806 |
| `session-chip` | 688 |
| `full-window` | 1745 |
| `markdown` | 16455 |
| `editor-vim` | 38654 |
| `engine` | 17064 |
| `ahead` | 1654 |
| `launch-remote` | 2458 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1597 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 16766 |
| `highlight` | 39889 |
| `highlight-build` | 57870 |
| `items-api` | 11155 |
| `highlight-sheet` | 4353 |
| `loader` | 2258 |
| `embed` | 15640 |
| `embed-frame` | 6928 |
| `embed-page` | 6275 |
