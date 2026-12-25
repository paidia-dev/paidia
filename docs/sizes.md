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
| `below-fold` | 19425 | 223503 | 39178 | – | 282106 |
| `upgrade` | 34205 | 212145 | 39178 | – | 285528 |
| `run` | 115077 | – | 19992 | – | 135069 |
| `run-click` | 19425 | – | 115644 | – | 135069 |
| `parts` | 117481 | – | 19992 | – | 137473 |
| `readonly-none` | 117481 | – | 19992 | 147037 | 284510 |
| `plain` | 120399 | – | 19992 | – | 140391 |
| `basic` | 242928 | – | 19992 | – | 262920 |
| `full` | 242928 | – | 39178 | 0 | 282106 |
| `headless` | – | – | – | – | – |
| `embed` | 260363 | – | 22251 | – | 282614 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 19425 |
| `static-sheet` | 4643 |
| `upgrade` | 14780 |
| `controls` | 21679 |
| `snapshot` | 5786 |
| `pane` | 14192 |
| `playground` | 71268 |
| `html` | 2087 |
| `diagnose` | 696 |
| `control` | 13024 |
| `tabs` | 2070 |
| `output` | 8811 |
| `item-host` | 910 |
| `view-code` | 1706 |
| `view-rare` | 2956 |
| `view-formula` | 2294 |
| `view-trace` | 1384 |
| `view-long-table` | 1284 |
| `view-tags` | 2428 |
| `view-goals` | 739 |
| `view-diagnostics` | 1749 |
| `view-graph` | 4732 |
| `view-svg` | 3115 |
| `view-image` | 2161 |
| `view-file` | 1390 |
| `view-frame` | 9829 |
| `view-canvas` | 1626 |
| `site-view` | 894 |
| `remote-notice` | 908 |
| `arranged` | 2247 |
| `parts` | 958 |
| `pane-toolbar` | 4502 |
| `items` | 14431 |
| `highlighter` | 19338 |
| `catalogue-check` | 847 |
| `titles` | 1312 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1470 |
| `editor-plain` | 3852 |
| `editor-lines` | 778 |
| `editor-basic` | 107879 |
| `editor-problems` | 1589 |
| `editor-search` | 5641 |
| `code-link` | 404 |
| `editor-lsp` | 7423 |
| `lsp-editor` | 393 |
| `editor-capable` | 1007 |
| `editor-refactor` | 1462 |
| `editor-pointer` | 537 |
| `editor-library` | 896 |
| `degradations` | 225 |
| `lsp` | 11493 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3734 |
| `bands` | 1375 |
| `marks-sheet` | 1091 |
| `diff-host` | 334 |
| `marks-lines` | 1694 |
| `marks-editor` | 824 |
| `notes` | 3238 |
| `notes-editor` | 2354 |
| `notes-button` | 4531 |
| `checks` | 387 |
| `hints` | 633 |
| `files-region` | 910 |
| `editor-markers` | 2842 |
| `diff` | 2021 |
| `compare` | 2135 |
| `follow` | 494 |
| `follow-editor` | 114 |
| `cells` | 734 |
| `remote` | 595 |
| `autorun` | 281 |
| `preload` | 762 |
| `input` | 1141 |
| `argv` | 197 |
| `canvas` | 630 |
| `input-live` | 845 |
| `steps` | 3736 |
| `stepper` | 1069 |
| `stepper-lines` | 677 |
| `input-line` | 1190 |
| `hints-region` | 3594 |
| `input-fields` | 1216 |
| `control-copy` | 2188 |
| `control-download` | 3034 |
| `control-share` | 445 |
| `control-check` | 305 |
| `control-exercise` | 240 |
| `control-expand` | 242 |
| `control-pin` | 263 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 176 |
| `examples` | 408 |
| `storage-codec` | 1603 |
| `stored` | 1584 |
| `share` | 482 |
| `session` | 1841 |
| `session-chip` | 689 |
| `full-window` | 1715 |
| `markdown` | 16455 |
| `editor-vim` | 38637 |
| `engine` | 19992 |
| `ahead` | 1707 |
| `launch-remote` | 1893 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1707 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 20155 |
| `highlight` | 42760 |
| `highlight-build` | 60730 |
| `items-api` | 11984 |
| `highlight-sheet` | 5047 |
| `loader` | 2230 |
| `embed` | 16046 |
| `embed-frame` | 10607 |
| `embed-page` | 10192 |
