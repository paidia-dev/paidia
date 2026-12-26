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
| `below-fold` | 20858 | 232735 | 42158 | – | 295751 |
| `upgrade` | 36599 | 220454 | 42158 | – | 299211 |
| `run` | 123779 | – | 22397 | – | 146176 |
| `run-click` | 20858 | – | 125318 | – | 146176 |
| `parts` | 126341 | – | 22397 | – | 148738 |
| `readonly-none` | 126341 | – | 22397 | 149575 | 298313 |
| `plain` | 129280 | – | 22397 | – | 151677 |
| `basic` | 253593 | – | 22397 | – | 275990 |
| `full` | 253593 | – | 42158 | 0 | 295751 |
| `headless` | – | – | – | – | – |
| `embed` | 271573 | – | 24825 | – | 296398 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20858 |
| `static-sheet` | 4983 |
| `upgrade` | 15741 |
| `controls` | 23394 |
| `snapshot` | 6114 |
| `pane` | 17212 |
| `playground` | 74670 |
| `not-loaded-words` | 12527 |
| `html` | 2230 |
| `diagnose` | 1172 |
| `control` | 14555 |
| `tabs` | 2077 |
| `output` | 8580 |
| `item-host` | 911 |
| `view-code` | 1773 |
| `view-rare` | 3067 |
| `view-formula` | 2319 |
| `view-trace` | 1411 |
| `view-long-table` | 1297 |
| `view-tags` | 2461 |
| `view-goals` | 738 |
| `view-diagnostics` | 1994 |
| `view-graph` | 5753 |
| `view-svg` | 3219 |
| `view-image` | 2160 |
| `view-file` | 1354 |
| `view-frame` | 10161 |
| `view-canvas` | 1834 |
| `site-view` | 896 |
| `two-versions` | 486 |
| `remote-notice` | 915 |
| `arranged` | 2260 |
| `parts` | 964 |
| `pane-toolbar` | 4546 |
| `items` | 14789 |
| `highlighter` | 19997 |
| `catalogue-check` | 842 |
| `titles` | 1340 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1476 |
| `editor-plain` | 4025 |
| `editor-lines` | 778 |
| `editor-basic` | 109603 |
| `editor-problems` | 1588 |
| `editor-search` | 5657 |
| `code-link` | 408 |
| `editor-lsp` | 8028 |
| `lsp-editor` | 396 |
| `editor-capable` | 991 |
| `editor-refactor` | 1882 |
| `editor-pointer` | 541 |
| `editor-library` | 926 |
| `degradations` | 225 |
| `lsp` | 11462 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3738 |
| `bands` | 1393 |
| `marks-sheet` | 1107 |
| `diff-host` | 334 |
| `marks-lines` | 1753 |
| `marks-editor` | 814 |
| `notes` | 5349 |
| `notes-editor` | 2381 |
| `notes-button` | 4480 |
| `checks` | 376 |
| `hints` | 627 |
| `hidden-region` | 796 |
| `files-region` | 941 |
| `editor-markers` | 2876 |
| `diff` | 2148 |
| `compare` | 2161 |
| `follow` | 525 |
| `follow-editor` | 114 |
| `cells` | 732 |
| `remote` | 858 |
| `autorun` | 282 |
| `preload` | 787 |
| `input` | 1143 |
| `argv` | 196 |
| `canvas` | 629 |
| `input-live` | 879 |
| `steps` | 3640 |
| `stepper` | 1064 |
| `stepper-lines` | 677 |
| `input-line` | 1052 |
| `hints-region` | 5594 |
| `input-fields` | 1218 |
| `control-copy` | 2329 |
| `control-download` | 2958 |
| `control-share` | 452 |
| `control-check` | 341 |
| `control-exercise` | 2438 |
| `control-expand` | 239 |
| `control-pin` | 294 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 178 |
| `control-wrap` | 178 |
| `examples` | 438 |
| `storage-codec` | 2242 |
| `stored` | 3289 |
| `share` | 651 |
| `session` | 2004 |
| `session-chip` | 716 |
| `full-window` | 1669 |
| `markdown` | 16455 |
| `editor-vim` | 38608 |
| `engine` | 22397 |
| `ahead` | 1712 |
| `launch-remote` | 1888 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1705 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 21575 |
| `highlight` | 45264 |
| `highlight-build` | 63283 |
| `items-api` | 13173 |
| `highlight-sheet` | 5217 |
| `loader` | 2250 |
| `embed` | 16744 |
| `embed-frame` | 11292 |
| `embed-page` | 10844 |
