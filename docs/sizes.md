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
| `below-fold` | 21697 | 237948 | 42053 | – | 301698 |
| `upgrade` | 39097 | 223997 | 42053 | – | 305147 |
| `run` | 129550 | – | 21346 | – | 150896 |
| `run-click` | 21697 | – | 129199 | – | 150896 |
| `parts` | 132304 | – | 21346 | – | 153650 |
| `readonly-none` | 132304 | – | 21346 | 150802 | 304452 |
| `plain` | 135107 | – | 21346 | – | 156453 |
| `basic` | 259645 | – | 21346 | – | 280991 |
| `full` | 259645 | – | 42053 | 0 | 301698 |
| `headless` | – | – | – | – | – |
| `embed` | 277860 | – | 23789 | – | 301649 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 21697 |
| `static-sheet` | 8327 |
| `upgrade` | 17400 |
| `controls` | 24214 |
| `snapshot` | 7342 |
| `pane` | 24570 |
| `playground` | 72009 |
| `not-loaded-words` | 14196 |
| `html` | 2218 |
| `diagnose` | 1163 |
| `control` | 15174 |
| `tabs` | 2047 |
| `output` | 4044 |
| `item-host` | 1197 |
| `view-code` | 1941 |
| `view-rare` | 3835 |
| `view-formula` | 2732 |
| `view-state` | 1888 |
| `view-cells` | 6813 |
| `view-sound` | 5035 |
| `view-wave` | 8270 |
| `view-trace` | 1501 |
| `view-long-table` | 1242 |
| `view-tags` | 2470 |
| `view-goals` | 756 |
| `view-diagnostics` | 2179 |
| `view-graph` | 6566 |
| `view-svg` | 4049 |
| `view-image` | 2862 |
| `view-areas` | 2609 |
| `view-file` | 1378 |
| `view-frame` | 10299 |
| `view-canvas` | 1837 |
| `site-view` | 869 |
| `two-versions` | 483 |
| `remote-notice` | 909 |
| `arranged` | 2177 |
| `parts` | 954 |
| `pane-toolbar` | 4490 |
| `items` | 10418 |
| `highlighter` | 19904 |
| `catalogue-check` | 845 |
| `titles` | 1535 |
| `highlight-translate` | 17588 |
| `editor-keys` | 1446 |
| `editor-plain` | 4111 |
| `editor-lines` | 751 |
| `editor-basic` | 109993 |
| `editor-problems` | 1846 |
| `editor-search` | 5553 |
| `code-link` | 412 |
| `other-places` | 916 |
| `editor-lsp` | 8926 |
| `lsp-editor` | 393 |
| `editor-capable` | 990 |
| `editor-refactor` | 1866 |
| `editor-pointer` | 609 |
| `editor-library` | 1116 |
| `abbreviations` | 790 |
| `abbreviations-editor` | 2660 |
| `degradations` | 236 |
| `lsp` | 11514 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 4109 |
| `bands` | 1391 |
| `marks-sheet` | 1106 |
| `diff-host` | 334 |
| `marks-places` | 1459 |
| `marks-lines` | 2166 |
| `marks-editor` | 961 |
| `notes` | 5391 |
| `notes-editor` | 2401 |
| `notes-button` | 4433 |
| `checks` | 384 |
| `hints` | 635 |
| `hidden-region` | 778 |
| `files-region` | 923 |
| `editor-markers` | 2887 |
| `diff` | 2235 |
| `compare` | 2122 |
| `follow` | 548 |
| `follow-editor` | 113 |
| `cells` | 999 |
| `linked-files` | 4516 |
| `remote` | 857 |
| `autorun` | 577 |
| `preload` | 748 |
| `input` | 2073 |
| `argv` | 491 |
| `canvas` | 614 |
| `input-live` | 856 |
| `steps` | 3580 |
| `stepper` | 1055 |
| `stepper-lines` | 677 |
| `input-line` | 1042 |
| `hints-region` | 5509 |
| `input-fields` | 2021 |
| `control-copy` | 2414 |
| `control-download` | 2954 |
| `control-share` | 453 |
| `control-check` | 344 |
| `control-exercise` | 2413 |
| `control-expand` | 232 |
| `control-mark` | 437 |
| `control-pin` | 285 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 254 |
| `control-history` | 179 |
| `control-undo` | 177 |
| `control-wrap` | 180 |
| `examples` | 2515 |
| `storage-codec` | 2265 |
| `stored` | 3561 |
| `share` | 888 |
| `session` | 2523 |
| `session-chip` | 714 |
| `full-window` | 1665 |
| `markdown` | 18569 |
| `editor-vim` | 38455 |
| `engine` | 21964 |
| `ahead` | 1668 |
| `unpack` | 83701 |
| `launch-remote` | 3448 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 807 |
| `sandbox-canvas` | 1694 |
| `sandbox-markup` | 268 |
| `sandbox-autorun` | 457 |
| `sandbox-threads` | 862 |
| `dagre` | 14280 |
| `index` | 22406 |
| `highlight` | 47436 |
| `highlight-build` | 65287 |
| `items-api` | 15350 |
| `highlight-sheet` | 5689 |
| `loader` | 2229 |
| `embed` | 17013 |
| `embed-frame` | 10874 |
| `embed-page` | 10435 |
| `pack` | 638 |
