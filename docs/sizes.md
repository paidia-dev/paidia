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
| `below-fold` | 19418 | 223349 | 38689 | – | 281456 |
| `upgrade` | 34079 | 212109 | 38689 | – | 284877 |
| `run` | 114932 | – | 19495 | – | 134427 |
| `run-click` | 19418 | – | 115009 | – | 134427 |
| `parts` | 117330 | – | 19495 | – | 136825 |
| `readonly-none` | 117330 | – | 19495 | 147029 | 283854 |
| `plain` | 120266 | – | 19495 | – | 139761 |
| `basic` | 242767 | – | 19495 | – | 262262 |
| `full` | 242767 | – | 38689 | 0 | 281456 |
| `headless` | – | – | – | – | – |
| `embed` | 260042 | – | 21785 | – | 281827 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 19418 |
| `static-sheet` | 4640 |
| `upgrade` | 14661 |
| `controls` | 22126 |
| `snapshot` | 5680 |
| `pane` | 14229 |
| `playground` | 70809 |
| `html` | 2093 |
| `diagnose` | 696 |
| `control` | 13061 |
| `tabs` | 2084 |
| `output` | 8698 |
| `item-host` | 910 |
| `view-code` | 1708 |
| `view-rare` | 2917 |
| `view-formula` | 2302 |
| `view-trace` | 1379 |
| `view-long-table` | 1293 |
| `view-tags` | 2427 |
| `view-goals` | 737 |
| `view-diagnostics` | 1737 |
| `view-graph` | 4725 |
| `view-svg` | 3128 |
| `view-image` | 2167 |
| `view-file` | 1344 |
| `view-frame` | 9761 |
| `view-canvas` | 1626 |
| `site-view` | 893 |
| `remote-notice` | 911 |
| `arranged` | 2245 |
| `parts` | 971 |
| `pane-toolbar` | 4267 |
| `items` | 14321 |
| `highlighter` | 19343 |
| `catalogue-check` | 847 |
| `titles` | 1310 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1473 |
| `editor-plain` | 3861 |
| `editor-lines` | 770 |
| `editor-basic` | 107855 |
| `editor-problems` | 1588 |
| `editor-search` | 5652 |
| `code-link` | 382 |
| `editor-lsp` | 7428 |
| `lsp-editor` | 397 |
| `editor-capable` | 1009 |
| `editor-refactor` | 1464 |
| `editor-pointer` | 536 |
| `editor-library` | 896 |
| `degradations` | 226 |
| `lsp` | 11492 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3733 |
| `bands` | 1371 |
| `marks-sheet` | 1088 |
| `diff-host` | 334 |
| `marks-lines` | 1692 |
| `marks-editor` | 826 |
| `notes` | 3235 |
| `notes-editor` | 2348 |
| `notes-button` | 4522 |
| `checks` | 376 |
| `hints` | 638 |
| `files-region` | 904 |
| `editor-markers` | 2867 |
| `diff` | 2019 |
| `compare` | 2137 |
| `follow` | 491 |
| `follow-editor` | 114 |
| `cells` | 739 |
| `remote` | 580 |
| `autorun` | 281 |
| `preload` | 761 |
| `input` | 1138 |
| `argv` | 202 |
| `canvas` | 627 |
| `input-live` | 840 |
| `steps` | 3739 |
| `stepper` | 1075 |
| `stepper-lines` | 675 |
| `input-line` | 1188 |
| `hints-region` | 3607 |
| `input-fields` | 1218 |
| `control-copy` | 2159 |
| `control-download` | 3036 |
| `control-share` | 445 |
| `control-check` | 327 |
| `control-exercise` | 240 |
| `control-expand` | 239 |
| `control-pin` | 270 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 176 |
| `examples` | 403 |
| `storage-codec` | 1603 |
| `stored` | 1585 |
| `share` | 490 |
| `session` | 1841 |
| `session-chip` | 688 |
| `full-window` | 1710 |
| `markdown` | 16455 |
| `editor-vim` | 38636 |
| `engine` | 19495 |
| `ahead` | 1702 |
| `launch-remote` | 1884 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1707 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 20147 |
| `highlight` | 42650 |
| `highlight-build` | 60644 |
| `items-api` | 11838 |
| `highlight-sheet` | 5042 |
| `loader` | 2258 |
| `embed` | 16042 |
| `embed-frame` | 10560 |
| `embed-page` | 10132 |
