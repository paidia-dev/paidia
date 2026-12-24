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
| `below-fold` | 16179 | 212320 | 34040 | – | 262539 |
| `upgrade` | 28297 | 201908 | 34040 | – | 264245 |
| `run` | 101143 | – | 17119 | – | 118262 |
| `parts` | 103292 | – | 17119 | – | 120411 |
| `readonly-none` | 103292 | – | 17119 | 144277 | 264688 |
| `plain` | 106420 | – | 17119 | – | 123539 |
| `basic` | 228499 | – | 17119 | – | 245618 |
| `full` | 228499 | – | 34040 | 0 | 262539 |
| `headless` | – | – | – | – | – |
| `embed` | 245612 | – | 19475 | – | 265087 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16179 |
| `static-sheet` | 3161 |
| `upgrade` | 12118 |
| `controls` | 19827 |
| `snapshot` | 5258 |
| `pane` | 12854 |
| `playground` | 61990 |
| `html` | 2148 |
| `diagnose` | 658 |
| `control` | 11442 |
| `tabs` | 2037 |
| `output` | 3782 |
| `item-host` | 912 |
| `view-code` | 1660 |
| `view-rare` | 2549 |
| `view-formula` | 2293 |
| `view-trace` | 1428 |
| `view-long-table` | 1294 |
| `view-tags` | 2158 |
| `view-goals` | 736 |
| `view-diagnostics` | 1398 |
| `view-graph` | 4626 |
| `view-svg` | 1952 |
| `view-image` | 1471 |
| `view-file` | 1354 |
| `view-frame` | 8657 |
| `view-canvas` | 1610 |
| `site-view` | 744 |
| `remote-notice` | 884 |
| `arranged` | 2240 |
| `parts` | 967 |
| `pane-toolbar` | 3661 |
| `items` | 13078 |
| `highlighter` | 20695 |
| `catalogue-check` | 856 |
| `titles` | 1332 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1476 |
| `editor-plain` | 3801 |
| `editor-lines` | 758 |
| `editor-basic` | 106021 |
| `editor-problems` | 1640 |
| `editor-search` | 5660 |
| `code-link` | 397 |
| `editor-lsp` | 7097 |
| `lsp-editor` | 370 |
| `editor-capable` | 961 |
| `editor-refactor` | 1422 |
| `editor-pointer` | 561 |
| `editor-library` | 898 |
| `degradations` | 227 |
| `lsp` | 9578 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3044 |
| `bands` | 1383 |
| `marks-sheet` | 1100 |
| `diff-host` | 334 |
| `marks-lines` | 1660 |
| `marks-editor` | 853 |
| `notes` | 3368 |
| `notes-editor` | 1781 |
| `notes-button` | 4222 |
| `checks` | 374 |
| `hints` | 668 |
| `files-region` | 932 |
| `editor-markers` | 2889 |
| `diff` | 1880 |
| `compare` | 2134 |
| `follow` | 490 |
| `follow-editor` | 112 |
| `cells` | 744 |
| `remote` | 567 |
| `autorun` | 282 |
| `preload` | 754 |
| `input` | 1178 |
| `argv` | 185 |
| `canvas` | 633 |
| `input-live` | 841 |
| `steps` | 3404 |
| `stepper` | 1106 |
| `stepper-lines` | 675 |
| `input-line` | 1195 |
| `hints-region` | 2393 |
| `input-fields` | 1118 |
| `control-copy` | 2016 |
| `control-download` | 3025 |
| `control-share` | 450 |
| `control-check` | 253 |
| `control-exercise` | 240 |
| `control-expand` | 239 |
| `control-pin` | 268 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 179 |
| `examples` | 349 |
| `storage-codec` | 1603 |
| `stored` | 1522 |
| `share` | 501 |
| `session` | 1817 |
| `session-chip` | 686 |
| `full-window` | 1751 |
| `markdown` | 16455 |
| `editor-vim` | 38610 |
| `engine` | 17119 |
| `ahead` | 1652 |
| `launch-remote` | 2466 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1596 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 16921 |
| `highlight` | 41227 |
| `highlight-build` | 59209 |
| `items-api` | 11227 |
| `highlight-sheet` | 4363 |
| `loader` | 2258 |
| `embed` | 15641 |
| `embed-frame` | 7787 |
| `embed-page` | 7208 |
