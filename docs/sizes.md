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
| `below-fold` | 20861 | 232711 | 42372 | – | 295944 |
| `upgrade` | 36588 | 220445 | 42372 | – | 299405 |
| `run` | 123885 | – | 22662 | – | 146547 |
| `run-click` | 20861 | – | 125686 | – | 146547 |
| `parts` | 126451 | – | 22662 | – | 149113 |
| `readonly-none` | 126451 | – | 22662 | 149397 | 298510 |
| `plain` | 129375 | – | 22662 | – | 152037 |
| `basic` | 253572 | – | 22662 | – | 276234 |
| `full` | 253572 | – | 42372 | 0 | 295944 |
| `headless` | – | – | – | – | – |
| `embed` | 271640 | – | 25098 | – | 296738 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20861 |
| `static-sheet` | 4977 |
| `upgrade` | 15727 |
| `controls` | 23414 |
| `snapshot` | 6114 |
| `pane` | 17176 |
| `playground` | 74801 |
| `not-loaded-words` | 12512 |
| `html` | 2230 |
| `diagnose` | 1172 |
| `control` | 14529 |
| `tabs` | 2085 |
| `output` | 8584 |
| `item-host` | 909 |
| `view-code` | 1845 |
| `view-rare` | 3062 |
| `view-formula` | 2326 |
| `view-trace` | 1410 |
| `view-long-table` | 1297 |
| `view-tags` | 2455 |
| `view-goals` | 745 |
| `view-diagnostics` | 1995 |
| `view-graph` | 5744 |
| `view-svg` | 3215 |
| `view-image` | 2159 |
| `view-file` | 1365 |
| `view-frame` | 10151 |
| `view-canvas` | 1833 |
| `site-view` | 907 |
| `two-versions` | 481 |
| `remote-notice` | 917 |
| `arranged` | 2256 |
| `parts` | 964 |
| `pane-toolbar` | 4541 |
| `items` | 14782 |
| `highlighter` | 19997 |
| `catalogue-check` | 848 |
| `titles` | 1343 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1470 |
| `editor-plain` | 4020 |
| `editor-lines` | 774 |
| `editor-basic` | 109482 |
| `editor-problems` | 1592 |
| `editor-search` | 5639 |
| `code-link` | 408 |
| `editor-lsp` | 8015 |
| `lsp-editor` | 396 |
| `editor-capable` | 987 |
| `editor-refactor` | 1876 |
| `editor-pointer` | 544 |
| `editor-library` | 926 |
| `degradations` | 227 |
| `lsp` | 11424 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3734 |
| `bands` | 1378 |
| `marks-sheet` | 1093 |
| `diff-host` | 334 |
| `marks-lines` | 1741 |
| `marks-editor` | 825 |
| `notes` | 5349 |
| `notes-editor` | 2382 |
| `notes-button` | 4461 |
| `checks` | 379 |
| `hints` | 632 |
| `hidden-region` | 787 |
| `files-region` | 946 |
| `editor-markers` | 2865 |
| `diff` | 2140 |
| `compare` | 2136 |
| `follow` | 525 |
| `follow-editor` | 113 |
| `cells` | 731 |
| `remote` | 859 |
| `autorun` | 280 |
| `preload` | 761 |
| `input` | 1141 |
| `argv` | 197 |
| `canvas` | 627 |
| `input-live` | 876 |
| `steps` | 3642 |
| `stepper` | 1064 |
| `stepper-lines` | 699 |
| `input-line` | 1053 |
| `hints-region` | 5590 |
| `input-fields` | 1224 |
| `control-copy` | 2329 |
| `control-download` | 2958 |
| `control-share` | 452 |
| `control-check` | 346 |
| `control-exercise` | 2443 |
| `control-expand` | 238 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 178 |
| `control-wrap` | 177 |
| `examples` | 439 |
| `storage-codec` | 2241 |
| `stored` | 3285 |
| `share` | 649 |
| `session` | 2004 |
| `session-chip` | 717 |
| `full-window` | 1668 |
| `markdown` | 16455 |
| `editor-vim` | 38606 |
| `engine` | 22662 |
| `ahead` | 1701 |
| `launch-remote` | 1891 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1704 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 21584 |
| `highlight` | 45249 |
| `highlight-build` | 63267 |
| `items-api` | 13173 |
| `highlight-sheet` | 5180 |
| `loader` | 2278 |
| `embed` | 16722 |
| `embed-frame` | 11292 |
| `embed-page` | 10844 |
