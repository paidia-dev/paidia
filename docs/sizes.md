# Sizes

What a page downloads of the elements, in brotli bytes (quality 11), as last recorded by
`node packages/element/sizes.ts <dir> --write` (do not edit it by hand). Without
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
| `below-fold` | 20662 | 231693 | 41366 | – | 293721 |
| `upgrade` | 36257 | 219540 | 41366 | – | 297163 |
| `run` | 123171 | – | 21794 | – | 144965 |
| `run-click` | 20662 | – | 124303 | – | 144965 |
| `parts` | 125707 | – | 21794 | – | 147501 |
| `readonly-none` | 125707 | – | 21794 | 148756 | 296257 |
| `plain` | 128624 | – | 21794 | – | 150418 |
| `basic` | 252355 | – | 21794 | – | 274149 |
| `full` | 252355 | – | 41366 | 0 | 293721 |
| `headless` | – | – | – | – | – |
| `embed` | 269577 | – | 24247 | – | 293824 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20662 |
| `static-sheet` | 4983 |
| `upgrade` | 15595 |
| `controls` | 23235 |
| `snapshot` | 5982 |
| `pane` | 17112 |
| `playground` | 74403 |
| `not-loaded-words` | 12405 |
| `html` | 2222 |
| `diagnose` | 1172 |
| `control` | 14427 |
| `tabs` | 2051 |
| `output` | 8441 |
| `item-host` | 903 |
| `view-code` | 1855 |
| `view-rare` | 3051 |
| `view-formula` | 2305 |
| `view-trace` | 1403 |
| `view-long-table` | 1303 |
| `view-tags` | 2447 |
| `view-goals` | 741 |
| `view-diagnostics` | 1963 |
| `view-graph` | 5681 |
| `view-svg` | 3173 |
| `view-image` | 2145 |
| `view-file` | 1348 |
| `view-frame` | 9887 |
| `view-canvas` | 1824 |
| `site-view` | 868 |
| `two-versions` | 480 |
| `remote-notice` | 894 |
| `arranged` | 2221 |
| `parts` | 934 |
| `pane-toolbar` | 4489 |
| `items` | 14628 |
| `highlighter` | 19896 |
| `catalogue-check` | 845 |
| `titles` | 1318 |
| `highlight-translate` | 17588 |
| `editor-keys` | 1448 |
| `editor-plain` | 4005 |
| `editor-lines` | 761 |
| `editor-basic` | 109088 |
| `editor-problems` | 1580 |
| `editor-search` | 5560 |
| `code-link` | 398 |
| `editor-lsp` | 7985 |
| `lsp-editor` | 399 |
| `editor-capable` | 981 |
| `editor-refactor` | 1868 |
| `editor-pointer` | 517 |
| `editor-library` | 911 |
| `degradations` | 233 |
| `lsp` | 11313 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3704 |
| `bands` | 1387 |
| `marks-sheet` | 1104 |
| `diff-host` | 334 |
| `marks-lines` | 1750 |
| `marks-editor` | 812 |
| `notes` | 5308 |
| `notes-editor` | 2359 |
| `notes-button` | 4445 |
| `checks` | 377 |
| `hints` | 623 |
| `hidden-region` | 787 |
| `files-region` | 926 |
| `editor-markers` | 2879 |
| `diff` | 2120 |
| `compare` | 2121 |
| `follow` | 522 |
| `follow-editor` | 114 |
| `cells` | 710 |
| `remote` | 856 |
| `autorun` | 281 |
| `preload` | 759 |
| `input` | 1117 |
| `argv` | 197 |
| `canvas` | 621 |
| `input-live` | 852 |
| `steps` | 3560 |
| `stepper` | 1052 |
| `stepper-lines` | 680 |
| `input-line` | 1041 |
| `hints-region` | 5514 |
| `input-fields` | 1214 |
| `control-copy` | 2281 |
| `control-download` | 2934 |
| `control-share` | 463 |
| `control-check` | 340 |
| `control-exercise` | 2410 |
| `control-expand` | 244 |
| `control-pin` | 266 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 176 |
| `control-wrap` | 176 |
| `examples` | 432 |
| `storage-codec` | 2205 |
| `stored` | 3270 |
| `share` | 647 |
| `session` | 1970 |
| `session-chip` | 712 |
| `full-window` | 1660 |
| `markdown` | 18569 |
| `editor-vim` | 38450 |
| `engine` | 21794 |
| `ahead` | 1663 |
| `unpack` | 83701 |
| `launch-remote` | 3315 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1687 |
| `sandbox-markup` | 268 |
| `sandbox-autorun` | 457 |
| `sandbox-threads` | 862 |
| `dagre` | 14280 |
| `index` | 21373 |
| `highlight` | 44916 |
| `highlight-build` | 62775 |
| `items-api` | 12968 |
| `highlight-sheet` | 5217 |
| `loader` | 2229 |
| `embed` | 15833 |
| `embed-frame` | 10024 |
| `embed-page` | 9551 |
