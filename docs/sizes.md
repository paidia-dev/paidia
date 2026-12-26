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
| `below-fold` | 20707 | 232541 | 42251 | – | 295499 |
| `upgrade` | 36433 | 220262 | 42251 | – | 298946 |
| `run` | 123469 | – | 22419 | – | 145888 |
| `run-click` | 20707 | – | 125181 | – | 145888 |
| `parts` | 126014 | – | 22419 | – | 148433 |
| `readonly-none` | 126014 | – | 22419 | 149611 | 298044 |
| `plain` | 128980 | – | 22419 | – | 151399 |
| `basic` | 253248 | – | 22419 | – | 275667 |
| `full` | 253248 | – | 42251 | 0 | 295499 |
| `headless` | – | – | – | – | – |
| `embed` | 271205 | – | 24859 | – | 296064 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20707 |
| `static-sheet` | 4983 |
| `upgrade` | 15726 |
| `controls` | 23268 |
| `snapshot` | 6022 |
| `pane` | 17142 |
| `playground` | 74550 |
| `not-loaded-words` | 12522 |
| `html` | 2232 |
| `diagnose` | 1190 |
| `control` | 14541 |
| `tabs` | 2083 |
| `output` | 8451 |
| `item-host` | 911 |
| `view-code` | 1790 |
| `view-rare` | 3068 |
| `view-formula` | 2321 |
| `view-trace` | 1403 |
| `view-long-table` | 1297 |
| `view-tags` | 2457 |
| `view-goals` | 737 |
| `view-diagnostics` | 2006 |
| `view-graph` | 5748 |
| `view-svg` | 3213 |
| `view-image` | 2163 |
| `view-file` | 1386 |
| `view-frame` | 10153 |
| `view-canvas` | 1623 |
| `site-view` | 899 |
| `two-versions` | 481 |
| `remote-notice` | 916 |
| `arranged` | 2255 |
| `parts` | 959 |
| `pane-toolbar` | 4545 |
| `items` | 14798 |
| `highlighter` | 19950 |
| `catalogue-check` | 847 |
| `titles` | 1338 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1472 |
| `editor-plain` | 4039 |
| `editor-lines` | 771 |
| `editor-basic` | 109619 |
| `editor-problems` | 1598 |
| `editor-search` | 5653 |
| `code-link` | 404 |
| `editor-lsp` | 8146 |
| `lsp-editor` | 393 |
| `editor-capable` | 988 |
| `editor-refactor` | 1880 |
| `editor-pointer` | 567 |
| `editor-library` | 919 |
| `degradations` | 226 |
| `lsp` | 11417 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3729 |
| `bands` | 1391 |
| `marks-sheet` | 1107 |
| `diff-host` | 334 |
| `marks-lines` | 1768 |
| `marks-editor` | 827 |
| `notes` | 5364 |
| `notes-editor` | 2388 |
| `notes-button` | 4489 |
| `checks` | 377 |
| `hints` | 634 |
| `hidden-region` | 794 |
| `files-region` | 945 |
| `editor-markers` | 2884 |
| `diff` | 2144 |
| `compare` | 2158 |
| `follow` | 528 |
| `follow-editor` | 112 |
| `cells` | 738 |
| `remote` | 862 |
| `autorun` | 284 |
| `preload` | 759 |
| `input` | 1146 |
| `argv` | 197 |
| `canvas` | 633 |
| `input-live` | 875 |
| `steps` | 3640 |
| `stepper` | 1065 |
| `stepper-lines` | 679 |
| `input-line` | 1052 |
| `hints-region` | 5596 |
| `input-fields` | 1215 |
| `control-copy` | 2302 |
| `control-download` | 2984 |
| `control-share` | 454 |
| `control-check` | 342 |
| `control-exercise` | 2437 |
| `control-expand` | 245 |
| `control-pin` | 289 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 178 |
| `control-wrap` | 176 |
| `examples` | 437 |
| `storage-codec` | 2250 |
| `stored` | 3285 |
| `share` | 654 |
| `session` | 2014 |
| `session-chip` | 722 |
| `full-window` | 1670 |
| `markdown` | 16455 |
| `editor-vim` | 38597 |
| `engine` | 22419 |
| `ahead` | 1707 |
| `launch-remote` | 1885 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1709 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 21439 |
| `highlight` | 45052 |
| `highlight-build` | 63066 |
| `items-api` | 13013 |
| `highlight-sheet` | 5217 |
| `loader` | 2250 |
| `embed` | 16716 |
| `embed-frame` | 11239 |
| `embed-page` | 10790 |
