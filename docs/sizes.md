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
| `below-fold` | 16154 | 212418 | 34032 | – | 262604 |
| `upgrade` | 28253 | 202021 | 34032 | – | 264306 |
| `run` | 101194 | – | 17118 | – | 118312 |
| `parts` | 103351 | – | 17118 | – | 120469 |
| `readonly-none` | 103351 | – | 17118 | 144292 | 264761 |
| `plain` | 106479 | – | 17118 | – | 123597 |
| `basic` | 228572 | – | 17118 | – | 245690 |
| `full` | 228572 | – | 34032 | 0 | 262604 |
| `headless` | – | – | – | – | – |
| `embed` | 245752 | – | 19474 | – | 265226 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16154 |
| `static-sheet` | 3161 |
| `upgrade` | 12099 |
| `controls` | 19835 |
| `snapshot` | 5244 |
| `pane` | 12878 |
| `playground` | 62035 |
| `html` | 2148 |
| `diagnose` | 658 |
| `control` | 11478 |
| `tabs` | 2037 |
| `output` | 3780 |
| `item-host` | 912 |
| `view-code` | 1659 |
| `view-rare` | 2550 |
| `view-formula` | 2300 |
| `view-trace` | 1435 |
| `view-long-table` | 1294 |
| `view-tags` | 2156 |
| `view-goals` | 738 |
| `view-diagnostics` | 1399 |
| `view-graph` | 4623 |
| `view-svg` | 1962 |
| `view-image` | 1477 |
| `view-file` | 1374 |
| `view-frame` | 8647 |
| `view-canvas` | 1606 |
| `site-view` | 745 |
| `remote-notice` | 893 |
| `arranged` | 2235 |
| `parts` | 961 |
| `pane-toolbar` | 3655 |
| `items` | 13076 |
| `highlighter` | 20695 |
| `catalogue-check` | 851 |
| `titles` | 1340 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1481 |
| `editor-plain` | 3804 |
| `editor-lines` | 762 |
| `editor-basic` | 106038 |
| `editor-problems` | 1640 |
| `editor-search` | 5665 |
| `code-link` | 397 |
| `editor-lsp` | 7103 |
| `lsp-editor` | 369 |
| `editor-capable` | 967 |
| `editor-refactor` | 1425 |
| `editor-pointer` | 534 |
| `editor-library` | 893 |
| `degradations` | 228 |
| `lsp` | 9566 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3042 |
| `bands` | 1382 |
| `marks-sheet` | 1100 |
| `diff-host` | 334 |
| `marks-lines` | 1663 |
| `marks-editor` | 844 |
| `notes` | 3376 |
| `notes-editor` | 1785 |
| `notes-button` | 4213 |
| `checks` | 382 |
| `hints` | 674 |
| `files-region` | 938 |
| `editor-markers` | 2884 |
| `diff` | 1879 |
| `compare` | 2140 |
| `follow` | 488 |
| `follow-editor` | 112 |
| `cells` | 747 |
| `remote` | 570 |
| `autorun` | 291 |
| `preload` | 749 |
| `input` | 1175 |
| `argv` | 194 |
| `canvas` | 631 |
| `input-live` | 843 |
| `steps` | 3408 |
| `stepper` | 1105 |
| `stepper-lines` | 676 |
| `input-line` | 1198 |
| `hints-region` | 2395 |
| `input-fields` | 1123 |
| `control-copy` | 2021 |
| `control-download` | 3023 |
| `control-share` | 450 |
| `control-check` | 253 |
| `control-exercise` | 240 |
| `control-expand` | 245 |
| `control-pin` | 269 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 179 |
| `examples` | 350 |
| `storage-codec` | 1603 |
| `stored` | 1529 |
| `share` | 503 |
| `session` | 1815 |
| `session-chip` | 689 |
| `full-window` | 1745 |
| `markdown` | 16455 |
| `editor-vim` | 38592 |
| `engine` | 17118 |
| `ahead` | 1654 |
| `launch-remote` | 2466 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1596 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 861 |
| `dagre` | 14538 |
| `index` | 16895 |
| `highlight` | 41213 |
| `highlight-build` | 59194 |
| `items-api` | 11221 |
| `highlight-sheet` | 4363 |
| `loader` | 2258 |
| `embed` | 15651 |
| `embed-frame` | 7079 |
| `embed-page` | 6423 |
