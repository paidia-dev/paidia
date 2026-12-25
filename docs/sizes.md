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
| `below-fold` | 17383 | 220516 | 37730 | – | 275629 |
| `upgrade` | 30423 | 209318 | 37730 | – | 277471 |
| `run` | 109274 | – | 18880 | – | 128154 |
| `parts` | 111488 | – | 18880 | – | 130368 |
| `readonly-none` | 111488 | – | 18880 | 147475 | 277843 |
| `plain` | 114611 | – | 18880 | – | 133491 |
| `basic` | 237899 | – | 18880 | – | 256779 |
| `full` | 237899 | – | 37730 | 0 | 275629 |
| `headless` | – | – | – | – | – |
| `embed` | 254929 | – | 21131 | – | 276060 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 17383 |
| `static-sheet` | 3392 |
| `upgrade` | 13040 |
| `controls` | 20349 |
| `snapshot` | 5649 |
| `pane` | 13904 |
| `playground` | 67602 |
| `html` | 2087 |
| `diagnose` | 697 |
| `control` | 12754 |
| `tabs` | 2090 |
| `output` | 8479 |
| `item-host` | 909 |
| `view-code` | 1692 |
| `view-rare` | 2749 |
| `view-formula` | 2297 |
| `view-trace` | 1387 |
| `view-long-table` | 1296 |
| `view-tags` | 2434 |
| `view-goals` | 741 |
| `view-diagnostics` | 1737 |
| `view-graph` | 4723 |
| `view-svg` | 2232 |
| `view-image` | 1469 |
| `view-file` | 1343 |
| `view-frame` | 9201 |
| `view-canvas` | 1619 |
| `site-view` | 893 |
| `remote-notice` | 914 |
| `arranged` | 2178 |
| `parts` | 953 |
| `pane-toolbar` | 4267 |
| `items` | 14240 |
| `highlighter` | 20662 |
| `catalogue-check` | 845 |
| `titles` | 1318 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1474 |
| `editor-plain` | 3863 |
| `editor-lines` | 746 |
| `editor-basic` | 107325 |
| `editor-problems` | 1587 |
| `editor-search` | 5639 |
| `code-link` | 405 |
| `editor-lsp` | 7218 |
| `lsp-editor` | 395 |
| `editor-capable` | 968 |
| `editor-refactor` | 1464 |
| `editor-pointer` | 531 |
| `editor-library` | 898 |
| `degradations` | 225 |
| `lsp` | 11362 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3131 |
| `bands` | 1381 |
| `marks-sheet` | 1091 |
| `diff-host` | 334 |
| `marks-lines` | 1692 |
| `marks-editor` | 823 |
| `notes` | 3192 |
| `notes-editor` | 2226 |
| `notes-button` | 4488 |
| `checks` | 380 |
| `hints` | 646 |
| `files-region` | 900 |
| `editor-markers` | 2852 |
| `diff` | 1861 |
| `compare` | 2121 |
| `follow` | 489 |
| `follow-editor` | 113 |
| `cells` | 732 |
| `remote` | 591 |
| `autorun` | 282 |
| `preload` | 762 |
| `input` | 1118 |
| `argv` | 196 |
| `canvas` | 630 |
| `input-live` | 841 |
| `steps` | 3699 |
| `stepper` | 1068 |
| `stepper-lines` | 675 |
| `input-line` | 1183 |
| `hints-region` | 3568 |
| `input-fields` | 1218 |
| `control-copy` | 2038 |
| `control-download` | 3024 |
| `control-share` | 444 |
| `control-check` | 305 |
| `control-exercise` | 240 |
| `control-expand` | 246 |
| `control-pin` | 261 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 184 |
| `examples` | 354 |
| `storage-codec` | 1603 |
| `stored` | 1569 |
| `share` | 485 |
| `session` | 1807 |
| `session-chip` | 692 |
| `full-window` | 1714 |
| `markdown` | 16455 |
| `editor-vim` | 38591 |
| `engine` | 18880 |
| `ahead` | 1711 |
| `launch-remote` | 1884 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1712 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 18115 |
| `highlight` | 42243 |
| `highlight-build` | 60238 |
| `items-api` | 11641 |
| `highlight-sheet` | 4952 |
| `loader` | 2258 |
| `embed` | 15776 |
| `embed-frame` | 8033 |
| `embed-page` | 7445 |
