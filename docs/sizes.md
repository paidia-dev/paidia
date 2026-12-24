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
| `below-fold` | 16440 | 216565 | 35767 | – | 268772 |
| `upgrade` | 28623 | 206085 | 35767 | – | 270475 |
| `run` | 104375 | – | 17067 | – | 121442 |
| `parts` | 106526 | – | 17067 | – | 123593 |
| `readonly-none` | 106526 | – | 17067 | 147330 | 270923 |
| `plain` | 109709 | – | 17067 | – | 126776 |
| `basic` | 233005 | – | 17067 | – | 250072 |
| `full` | 233005 | – | 35767 | 0 | 268772 |
| `headless` | – | – | – | – | – |
| `embed` | 249860 | – | 19392 | – | 269252 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 16440 |
| `static-sheet` | 3265 |
| `upgrade` | 12183 |
| `controls` | 20136 |
| `snapshot` | 5296 |
| `pane` | 13466 |
| `playground` | 64264 |
| `html` | 2147 |
| `diagnose` | 689 |
| `control` | 12505 |
| `tabs` | 2085 |
| `output` | 3765 |
| `item-host` | 910 |
| `view-code` | 1688 |
| `view-rare` | 2610 |
| `view-formula` | 2298 |
| `view-trace` | 1381 |
| `view-long-table` | 1285 |
| `view-tags` | 2167 |
| `view-goals` | 741 |
| `view-diagnostics` | 1455 |
| `view-graph` | 4669 |
| `view-svg` | 1961 |
| `view-image` | 1470 |
| `view-file` | 1345 |
| `view-frame` | 8583 |
| `view-canvas` | 1629 |
| `site-view` | 745 |
| `remote-notice` | 911 |
| `arranged` | 2237 |
| `parts` | 956 |
| `pane-toolbar` | 4205 |
| `items` | 13173 |
| `highlighter` | 20706 |
| `catalogue-check` | 849 |
| `titles` | 1334 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1474 |
| `editor-plain` | 3860 |
| `editor-lines` | 758 |
| `editor-basic` | 107286 |
| `editor-problems` | 1587 |
| `editor-search` | 5649 |
| `code-link` | 385 |
| `editor-lsp` | 7220 |
| `lsp-editor` | 394 |
| `editor-capable` | 974 |
| `editor-refactor` | 1466 |
| `editor-pointer` | 530 |
| `editor-library` | 897 |
| `degradations` | 220 |
| `lsp` | 11210 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 3138 |
| `bands` | 1369 |
| `marks-sheet` | 1085 |
| `diff-host` | 334 |
| `marks-lines` | 1705 |
| `marks-editor` | 826 |
| `notes` | 3333 |
| `notes-editor` | 2222 |
| `notes-button` | 4401 |
| `checks` | 372 |
| `hints` | 638 |
| `files-region` | 908 |
| `editor-markers` | 2849 |
| `diff` | 1868 |
| `compare` | 2118 |
| `follow` | 489 |
| `follow-editor` | 112 |
| `cells` | 730 |
| `remote` | 566 |
| `autorun` | 280 |
| `preload` | 759 |
| `input` | 1130 |
| `argv` | 196 |
| `canvas` | 632 |
| `input-live` | 834 |
| `steps` | 3568 |
| `stepper` | 1076 |
| `stepper-lines` | 675 |
| `input-line` | 1193 |
| `hints-region` | 2397 |
| `input-fields` | 1216 |
| `control-copy` | 2014 |
| `control-download` | 3023 |
| `control-share` | 444 |
| `control-check` | 310 |
| `control-exercise` | 240 |
| `control-expand` | 244 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 175 |
| `examples` | 349 |
| `storage-codec` | 1603 |
| `stored` | 1570 |
| `share` | 498 |
| `session` | 1807 |
| `session-chip` | 691 |
| `full-window` | 1739 |
| `markdown` | 16455 |
| `editor-vim` | 38611 |
| `engine` | 17067 |
| `ahead` | 1648 |
| `launch-remote` | 2474 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1713 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 17180 |
| `highlight` | 41533 |
| `highlight-build` | 59526 |
| `items-api` | 11284 |
| `highlight-sheet` | 4835 |
| `loader` | 2258 |
| `embed` | 15673 |
| `embed-frame` | 8033 |
| `embed-page` | 7445 |
