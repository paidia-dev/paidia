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
| `below-fold` | 14190 | 190176 | 28827 | – | 233193 |
| `upgrade` | 23968 | 182103 | 28827 | – | 234898 |
| `run` | 81095 | – | 13089 | – | 94184 |
| `parts` | 83159 | – | 13089 | – | 96248 |
| `readonly-none` | 83159 | – | 13089 | 139009 | 235257 |
| `plain` | 86097 | – | 13089 | – | 99186 |
| `basic` | 204366 | – | 13089 | – | 217455 |
| `full` | 204366 | – | 28827 | – | 233193 |
| `headless` | – | – | – | – | – |
| `embed` | 217826 | – | 15096 | – | 232922 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 14190 |
| `static-sheet` | 1260 |
| `upgrade` | 9778 |
| `controls` | 16697 |
| `snapshot` | 3782 |
| `pane` | 10086 |
| `playground` | 48424 |
| `html` | 1839 |
| `diagnose` | 558 |
| `control` | 8986 |
| `output` | 1615 |
| `item-host` | 713 |
| `view-code` | 1414 |
| `view-rare` | 1276 |
| `view-tags` | 2136 |
| `view-goals` | 737 |
| `view-diagnostics` | 808 |
| `view-graph` | 3239 |
| `view-svg` | 925 |
| `view-frame` | 3306 |
| `site-view` | 737 |
| `remote-notice` | 815 |
| `pane-toolbar` | 2509 |
| `items` | 10765 |
| `highlighter` | 20667 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1469 |
| `editor-plain` | 3533 |
| `editor-lines` | 759 |
| `editor-basic` | 101971 |
| `editor-lsp` | 7674 |
| `lsp-editor` | 357 |
| `editor-capable` | 971 |
| `editor-refactor` | 1429 |
| `degradations` | 222 |
| `lsp` | 7825 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2595 |
| `bands` | 1135 |
| `marks-sheet` | 851 |
| `diff-host` | 334 |
| `marks-editor` | 779 |
| `notes` | 2429 |
| `notes-editor` | 1861 |
| `notes-lines` | 1200 |
| `files-region` | 936 |
| `editor-markers` | 2712 |
| `diff` | 1572 |
| `compare` | 1820 |
| `follow` | 485 |
| `follow-editor` | 112 |
| `cells` | 740 |
| `remote` | 568 |
| `autorun` | 282 |
| `input` | 903 |
| `argv` | 183 |
| `input-live` | 837 |
| `steps` | 2413 |
| `stepper` | 1094 |
| `stepper-lines` | 692 |
| `input-line` | 1087 |
| `input-fields` | 1029 |
| `control-copy` | 1140 |
| `control-download` | 1360 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 277 |
| `examples` | 323 |
| `storage-codec` | 1603 |
| `stored` | 857 |
| `share` | 485 |
| `session` | 1448 |
| `session-chip` | 505 |
| `markdown` | 16455 |
| `editor-vim` | 35752 |
| `engine` | 13089 |
| `launch-remote` | 2453 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14913 |
| `highlight` | 37448 |
| `highlight-build` | 55430 |
| `items-api` | 7607 |
| `highlight-sheet` | 3629 |
| `loader` | 2258 |
| `embed` | 12580 |
| `embed-frame` | 5658 |
| `embed-page` | 4999 |
