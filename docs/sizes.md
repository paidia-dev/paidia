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
| `below-fold` | 19428 | 223735 | 38062 | – | 281225 |
| `upgrade` | 34086 | 212503 | 38062 | – | 284651 |
| `run` | 114396 | – | 18879 | – | 133275 |
| `run-click` | 19428 | – | 113847 | – | 133275 |
| `parts` | 116804 | – | 18879 | – | 135683 |
| `readonly-none` | 116804 | – | 18879 | 147950 | 283633 |
| `plain` | 119730 | – | 18879 | – | 138609 |
| `basic` | 243163 | – | 18879 | – | 262042 |
| `full` | 243163 | – | 38062 | 0 | 281225 |
| `headless` | – | – | – | – | – |
| `embed` | 260290 | – | 21167 | – | 281457 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 19428 |
| `static-sheet` | 4630 |
| `upgrade` | 14658 |
| `controls` | 22126 |
| `snapshot` | 5668 |
| `pane` | 14182 |
| `playground` | 70306 |
| `html` | 2092 |
| `diagnose` | 696 |
| `control` | 13019 |
| `tabs` | 2085 |
| `output` | 8701 |
| `item-host` | 915 |
| `view-code` | 1702 |
| `view-rare` | 2754 |
| `view-formula` | 2299 |
| `view-trace` | 1384 |
| `view-long-table` | 1283 |
| `view-tags` | 2432 |
| `view-goals` | 740 |
| `view-diagnostics` | 1747 |
| `view-graph` | 4737 |
| `view-svg` | 2284 |
| `view-image` | 1473 |
| `view-file` | 1347 |
| `view-frame` | 9236 |
| `view-canvas` | 1631 |
| `site-view` | 894 |
| `remote-notice` | 910 |
| `arranged` | 2248 |
| `parts` | 958 |
| `pane-toolbar` | 4265 |
| `items` | 14302 |
| `highlighter` | 20663 |
| `catalogue-check` | 849 |
| `titles` | 1318 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1474 |
| `editor-plain` | 3860 |
| `editor-lines` | 782 |
| `editor-basic` | 107466 |
| `editor-problems` | 1588 |
| `editor-search` | 5649 |
| `code-link` | 386 |
| `editor-lsp` | 7424 |
| `lsp-editor` | 395 |
| `editor-capable` | 1009 |
| `editor-refactor` | 1463 |
| `editor-pointer` | 537 |
| `editor-library` | 895 |
| `degradations` | 225 |
| `lsp` | 11488 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3732 |
| `bands` | 1376 |
| `marks-sheet` | 1094 |
| `diff-host` | 334 |
| `marks-lines` | 1695 |
| `marks-editor` | 825 |
| `notes` | 3242 |
| `notes-editor` | 2349 |
| `notes-button` | 4528 |
| `checks` | 378 |
| `hints` | 622 |
| `files-region` | 905 |
| `editor-markers` | 2843 |
| `diff` | 1864 |
| `compare` | 2140 |
| `follow` | 494 |
| `follow-editor` | 112 |
| `cells` | 736 |
| `remote` | 589 |
| `autorun` | 281 |
| `preload` | 763 |
| `input` | 1116 |
| `argv` | 196 |
| `canvas` | 635 |
| `input-live` | 843 |
| `steps` | 3740 |
| `stepper` | 1070 |
| `stepper-lines` | 676 |
| `input-line` | 1191 |
| `hints-region` | 3598 |
| `input-fields` | 1244 |
| `control-copy` | 2016 |
| `control-download` | 3029 |
| `control-share` | 445 |
| `control-check` | 331 |
| `control-exercise` | 240 |
| `control-expand` | 238 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 176 |
| `examples` | 380 |
| `storage-codec` | 1603 |
| `stored` | 1573 |
| `share` | 482 |
| `session` | 1837 |
| `session-chip` | 691 |
| `full-window` | 1715 |
| `markdown` | 16455 |
| `editor-vim` | 38587 |
| `engine` | 18879 |
| `ahead` | 1704 |
| `launch-remote` | 1886 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1707 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 20157 |
| `highlight` | 43961 |
| `highlight-build` | 61950 |
| `items-api` | 11667 |
| `highlight-sheet` | 5027 |
| `loader` | 2258 |
| `embed` | 15864 |
| `embed-frame` | 10533 |
| `embed-page` | 10114 |
