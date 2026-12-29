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
| `below-fold` | 21084 | 236722 | 42383 | – | 300189 |
| `upgrade` | 38184 | 223055 | 42383 | – | 303622 |
| `run` | 127831 | – | 21830 | – | 149661 |
| `run-click` | 21084 | – | 128577 | – | 149661 |
| `parts` | 130564 | – | 21830 | – | 152394 |
| `readonly-none` | 130564 | – | 21830 | 150528 | 302922 |
| `plain` | 133384 | – | 21830 | – | 155214 |
| `basic` | 257806 | – | 21830 | – | 279636 |
| `full` | 257806 | – | 42383 | 0 | 300189 |
| `headless` | – | – | – | – | – |
| `embed` | 275724 | – | 24297 | – | 300021 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 21084 |
| `static-sheet` | 5693 |
| `upgrade` | 17100 |
| `controls` | 23554 |
| `snapshot` | 7181 |
| `pane` | 23682 |
| `playground` | 71869 |
| `not-loaded-words` | 13913 |
| `html` | 2223 |
| `diagnose` | 1173 |
| `control` | 14840 |
| `tabs` | 2051 |
| `output` | 3954 |
| `item-host` | 1117 |
| `view-code` | 1952 |
| `view-rare` | 3660 |
| `view-formula` | 2522 |
| `view-state` | 1763 |
| `view-sound` | 4247 |
| `view-trace` | 1325 |
| `view-long-table` | 1240 |
| `view-tags` | 2479 |
| `view-goals` | 748 |
| `view-diagnostics` | 2009 |
| `view-graph` | 5776 |
| `view-svg` | 3717 |
| `view-image` | 2335 |
| `view-areas` | 2376 |
| `view-file` | 1385 |
| `view-frame` | 9907 |
| `view-canvas` | 1824 |
| `site-view` | 874 |
| `two-versions` | 484 |
| `remote-notice` | 903 |
| `arranged` | 2241 |
| `parts` | 930 |
| `pane-toolbar` | 4500 |
| `items` | 10291 |
| `highlighter` | 19892 |
| `catalogue-check` | 847 |
| `titles` | 1331 |
| `highlight-translate` | 17588 |
| `editor-keys` | 1448 |
| `editor-plain` | 4105 |
| `editor-lines` | 751 |
| `editor-basic` | 109883 |
| `editor-problems` | 1849 |
| `editor-search` | 5555 |
| `code-link` | 409 |
| `other-places` | 728 |
| `editor-lsp` | 8837 |
| `lsp-editor` | 399 |
| `editor-capable` | 989 |
| `editor-refactor` | 1861 |
| `editor-pointer` | 615 |
| `editor-library` | 917 |
| `abbreviations` | 692 |
| `abbreviations-editor` | 2456 |
| `degradations` | 225 |
| `lsp` | 11441 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 4114 |
| `bands` | 1383 |
| `marks-sheet` | 1105 |
| `diff-host` | 334 |
| `marks-places` | 1460 |
| `marks-lines` | 2161 |
| `marks-editor` | 958 |
| `notes` | 5417 |
| `notes-editor` | 2400 |
| `notes-button` | 4435 |
| `checks` | 384 |
| `hints` | 620 |
| `hidden-region` | 791 |
| `files-region` | 930 |
| `editor-markers` | 2886 |
| `diff` | 2241 |
| `compare` | 2117 |
| `follow` | 521 |
| `follow-editor` | 112 |
| `cells` | 1001 |
| `linked-files` | 4469 |
| `remote` | 856 |
| `autorun` | 572 |
| `preload` | 758 |
| `input` | 2041 |
| `argv` | 480 |
| `canvas` | 624 |
| `input-live` | 851 |
| `steps` | 3564 |
| `stepper` | 1065 |
| `stepper-lines` | 674 |
| `input-line` | 1043 |
| `hints-region` | 5522 |
| `input-fields` | 2019 |
| `control-copy` | 2379 |
| `control-download` | 2930 |
| `control-share` | 454 |
| `control-check` | 343 |
| `control-exercise` | 2412 |
| `control-expand` | 236 |
| `control-mark` | 438 |
| `control-pin` | 266 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 254 |
| `control-history` | 179 |
| `control-undo` | 178 |
| `control-wrap` | 176 |
| `examples` | 2513 |
| `storage-codec` | 2257 |
| `stored` | 3561 |
| `share` | 686 |
| `session` | 2511 |
| `session-chip` | 717 |
| `full-window` | 1671 |
| `markdown` | 18569 |
| `editor-vim` | 38448 |
| `engine` | 21830 |
| `ahead` | 1668 |
| `unpack` | 83701 |
| `launch-remote` | 3316 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1691 |
| `sandbox-markup` | 268 |
| `sandbox-autorun` | 457 |
| `sandbox-threads` | 862 |
| `dagre` | 14280 |
| `index` | 21790 |
| `highlight` | 46543 |
| `highlight-build` | 64399 |
| `items-api` | 14357 |
| `highlight-sheet` | 5354 |
| `loader` | 2229 |
| `embed` | 16662 |
| `embed-frame` | 10658 |
| `embed-page` | 10170 |
| `pack` | 638 |
