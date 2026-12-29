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
| `below-fold` | 21530 | 237023 | 42392 | – | 300945 |
| `upgrade` | 38692 | 223309 | 42392 | – | 304393 |
| `run` | 128576 | – | 21833 | – | 150409 |
| `run-click` | 21530 | – | 128879 | – | 150409 |
| `parts` | 131321 | – | 21833 | – | 153154 |
| `readonly-none` | 131321 | – | 21833 | 150536 | 303690 |
| `plain` | 134138 | – | 21833 | – | 155971 |
| `basic` | 258553 | – | 21833 | – | 280386 |
| `full` | 258553 | – | 42392 | 0 | 300945 |
| `headless` | – | – | – | – | – |
| `embed` | 276782 | – | 24288 | – | 301070 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 21530 |
| `static-sheet` | 6293 |
| `upgrade` | 17162 |
| `controls` | 24027 |
| `snapshot` | 7233 |
| `pane` | 23892 |
| `playground` | 71904 |
| `not-loaded-words` | 13967 |
| `html` | 2220 |
| `diagnose` | 1167 |
| `control` | 14939 |
| `tabs` | 2051 |
| `output` | 4012 |
| `item-host` | 1165 |
| `view-code` | 1945 |
| `view-rare` | 3747 |
| `view-formula` | 2612 |
| `view-state` | 1847 |
| `view-sound` | 5189 |
| `view-wave` | 8201 |
| `view-trace` | 1326 |
| `view-long-table` | 1239 |
| `view-tags` | 2473 |
| `view-goals` | 748 |
| `view-diagnostics` | 2169 |
| `view-graph` | 5772 |
| `view-svg` | 3916 |
| `view-image` | 2733 |
| `view-areas` | 2480 |
| `view-file` | 1376 |
| `view-frame` | 10001 |
| `view-canvas` | 1831 |
| `site-view` | 868 |
| `two-versions` | 482 |
| `remote-notice` | 906 |
| `arranged` | 2178 |
| `parts` | 951 |
| `pane-toolbar` | 4496 |
| `items` | 10300 |
| `highlighter` | 19871 |
| `catalogue-check` | 847 |
| `titles` | 1420 |
| `highlight-translate` | 17588 |
| `editor-keys` | 1449 |
| `editor-plain` | 4113 |
| `editor-lines` | 765 |
| `editor-basic` | 109905 |
| `editor-problems` | 1846 |
| `editor-search` | 5555 |
| `code-link` | 410 |
| `other-places` | 826 |
| `editor-lsp` | 8811 |
| `lsp-editor` | 394 |
| `editor-capable` | 996 |
| `editor-refactor` | 1865 |
| `editor-pointer` | 607 |
| `editor-library` | 1008 |
| `abbreviations` | 700 |
| `abbreviations-editor` | 2498 |
| `degradations` | 227 |
| `lsp` | 11478 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 4114 |
| `bands` | 1387 |
| `marks-sheet` | 1106 |
| `diff-host` | 334 |
| `marks-places` | 1460 |
| `marks-lines` | 2168 |
| `marks-editor` | 958 |
| `notes` | 5412 |
| `notes-editor` | 2395 |
| `notes-button` | 4435 |
| `checks` | 381 |
| `hints` | 621 |
| `hidden-region` | 787 |
| `files-region` | 922 |
| `editor-markers` | 2886 |
| `diff` | 2214 |
| `compare` | 2117 |
| `follow` | 547 |
| `follow-editor` | 112 |
| `cells` | 1014 |
| `linked-files` | 4494 |
| `remote` | 855 |
| `autorun` | 577 |
| `preload` | 746 |
| `input` | 2070 |
| `argv` | 482 |
| `canvas` | 622 |
| `input-live` | 861 |
| `steps` | 3578 |
| `stepper` | 1060 |
| `stepper-lines` | 678 |
| `input-line` | 1039 |
| `hints-region` | 5526 |
| `input-fields` | 2020 |
| `control-copy` | 2399 |
| `control-download` | 2960 |
| `control-share` | 456 |
| `control-check` | 340 |
| `control-exercise` | 2412 |
| `control-expand` | 233 |
| `control-mark` | 439 |
| `control-pin` | 270 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 254 |
| `control-history` | 179 |
| `control-undo` | 177 |
| `control-wrap` | 181 |
| `examples` | 2514 |
| `storage-codec` | 2265 |
| `stored` | 3562 |
| `share` | 889 |
| `session` | 2516 |
| `session-chip` | 714 |
| `full-window` | 1660 |
| `markdown` | 18569 |
| `editor-vim` | 38451 |
| `engine` | 21833 |
| `ahead` | 1666 |
| `unpack` | 83701 |
| `launch-remote` | 3325 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1690 |
| `sandbox-markup` | 268 |
| `sandbox-autorun` | 457 |
| `sandbox-threads` | 862 |
| `dagre` | 14280 |
| `index` | 22247 |
| `highlight` | 47008 |
| `highlight-build` | 64863 |
| `items-api` | 14454 |
| `highlight-sheet` | 5478 |
| `loader` | 2229 |
| `embed` | 16869 |
| `embed-frame` | 10703 |
| `embed-page` | 10203 |
| `pack` | 638 |
