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
| `below-fold` | 18887 | 223002 | 38051 | – | 279940 |
| `upgrade` | 33540 | 211770 | 38051 | – | 283361 |
| `run` | 113200 | – | 18908 | – | 132108 |
| `parts` | 115610 | – | 18908 | – | 134518 |
| `readonly-none` | 115610 | – | 18908 | 147832 | 282350 |
| `plain` | 118520 | – | 18908 | – | 137428 |
| `basic` | 241889 | – | 18908 | – | 260797 |
| `full` | 241889 | – | 38051 | 0 | 279940 |
| `headless` | – | – | – | – | – |
| `embed` | 259018 | – | 21158 | – | 280176 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 18887 |
| `static-sheet` | 3441 |
| `upgrade` | 14653 |
| `controls` | 22126 |
| `snapshot` | 5668 |
| `pane` | 14133 |
| `playground` | 69700 |
| `html` | 2087 |
| `diagnose` | 696 |
| `control` | 12976 |
| `tabs` | 2077 |
| `output` | 8686 |
| `item-host` | 919 |
| `view-code` | 1694 |
| `view-rare` | 2754 |
| `view-formula` | 2299 |
| `view-trace` | 1385 |
| `view-long-table` | 1294 |
| `view-tags` | 2432 |
| `view-goals` | 741 |
| `view-diagnostics` | 1740 |
| `view-graph` | 4727 |
| `view-svg` | 2243 |
| `view-image` | 1474 |
| `view-file` | 1352 |
| `view-frame` | 9213 |
| `view-canvas` | 1620 |
| `site-view` | 894 |
| `remote-notice` | 911 |
| `arranged` | 2246 |
| `parts` | 958 |
| `pane-toolbar` | 4270 |
| `items` | 14302 |
| `highlighter` | 20663 |
| `catalogue-check` | 849 |
| `titles` | 1318 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1474 |
| `editor-plain` | 3846 |
| `editor-lines` | 770 |
| `editor-basic` | 107388 |
| `editor-problems` | 1589 |
| `editor-search` | 5652 |
| `code-link` | 403 |
| `editor-lsp` | 7433 |
| `lsp-editor` | 398 |
| `editor-capable` | 1011 |
| `editor-refactor` | 1460 |
| `editor-pointer` | 534 |
| `editor-library` | 894 |
| `degradations` | 226 |
| `lsp` | 11437 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3736 |
| `bands` | 1369 |
| `marks-sheet` | 1084 |
| `diff-host` | 334 |
| `marks-lines` | 1695 |
| `marks-editor` | 822 |
| `notes` | 3213 |
| `notes-editor` | 2227 |
| `notes-button` | 4493 |
| `checks` | 370 |
| `hints` | 626 |
| `files-region` | 898 |
| `editor-markers` | 2856 |
| `diff` | 1867 |
| `compare` | 2136 |
| `follow` | 494 |
| `follow-editor` | 113 |
| `cells` | 734 |
| `remote` | 580 |
| `autorun` | 280 |
| `preload` | 762 |
| `input` | 1117 |
| `argv` | 195 |
| `canvas` | 624 |
| `input-live` | 838 |
| `steps` | 3700 |
| `stepper` | 1076 |
| `stepper-lines` | 676 |
| `input-line` | 1193 |
| `hints-region` | 3562 |
| `input-fields` | 1216 |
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
| `examples` | 349 |
| `storage-codec` | 1603 |
| `stored` | 1568 |
| `share` | 487 |
| `session` | 1829 |
| `session-chip` | 695 |
| `full-window` | 1716 |
| `markdown` | 16455 |
| `editor-vim` | 38586 |
| `engine` | 18908 |
| `ahead` | 1704 |
| `launch-remote` | 1895 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1710 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 19614 |
| `highlight` | 43961 |
| `highlight-build` | 61950 |
| `items-api` | 11667 |
| `highlight-sheet` | 4969 |
| `loader` | 2258 |
| `embed` | 15854 |
| `embed-frame` | 10533 |
| `embed-page` | 10114 |
