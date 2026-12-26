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
| `below-fold` | 20865 | 232664 | 42157 | – | 295686 |
| `upgrade` | 36613 | 220380 | 42157 | – | 299150 |
| `run` | 123769 | – | 22403 | – | 146172 |
| `run-click` | 20865 | – | 125307 | – | 146172 |
| `parts` | 126312 | – | 22403 | – | 148715 |
| `readonly-none` | 126312 | – | 22403 | 149514 | 298229 |
| `plain` | 129275 | – | 22403 | – | 151678 |
| `basic` | 253529 | – | 22403 | – | 275932 |
| `full` | 253529 | – | 42157 | 0 | 295686 |
| `headless` | – | – | – | – | – |
| `embed` | 271484 | – | 24816 | – | 296300 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20865 |
| `static-sheet` | 4983 |
| `upgrade` | 15748 |
| `controls` | 23422 |
| `snapshot` | 6114 |
| `pane` | 17223 |
| `playground` | 74628 |
| `not-loaded-words` | 12530 |
| `html` | 2230 |
| `diagnose` | 1172 |
| `control` | 14534 |
| `tabs` | 2082 |
| `output` | 8544 |
| `item-host` | 909 |
| `view-code` | 1776 |
| `view-rare` | 3062 |
| `view-formula` | 2322 |
| `view-trace` | 1404 |
| `view-long-table` | 1298 |
| `view-tags` | 2453 |
| `view-goals` | 739 |
| `view-diagnostics` | 1999 |
| `view-graph` | 5746 |
| `view-svg` | 3213 |
| `view-image` | 2170 |
| `view-file` | 1347 |
| `view-frame` | 10158 |
| `view-canvas` | 1833 |
| `site-view` | 902 |
| `two-versions` | 482 |
| `remote-notice` | 920 |
| `arranged` | 2251 |
| `parts` | 964 |
| `pane-toolbar` | 4544 |
| `items` | 14802 |
| `highlighter` | 19997 |
| `catalogue-check` | 842 |
| `titles` | 1342 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1468 |
| `editor-plain` | 4038 |
| `editor-lines` | 774 |
| `editor-basic` | 109557 |
| `editor-problems` | 1591 |
| `editor-search` | 5651 |
| `code-link` | 408 |
| `editor-lsp` | 8027 |
| `lsp-editor` | 394 |
| `editor-capable` | 995 |
| `editor-refactor` | 1877 |
| `editor-pointer` | 540 |
| `editor-library` | 926 |
| `degradations` | 226 |
| `lsp` | 11458 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3734 |
| `bands` | 1386 |
| `marks-sheet` | 1102 |
| `diff-host` | 334 |
| `marks-lines` | 1753 |
| `marks-editor` | 816 |
| `notes` | 5350 |
| `notes-editor` | 2382 |
| `notes-button` | 4484 |
| `checks` | 382 |
| `hints` | 632 |
| `hidden-region` | 794 |
| `files-region` | 945 |
| `editor-markers` | 2882 |
| `diff` | 2145 |
| `compare` | 2156 |
| `follow` | 526 |
| `follow-editor` | 111 |
| `cells` | 734 |
| `remote` | 861 |
| `autorun` | 290 |
| `preload` | 761 |
| `input` | 1143 |
| `argv` | 198 |
| `canvas` | 635 |
| `input-live` | 878 |
| `steps` | 3645 |
| `stepper` | 1063 |
| `stepper-lines` | 677 |
| `input-line` | 1052 |
| `hints-region` | 5596 |
| `input-fields` | 1218 |
| `control-copy` | 2329 |
| `control-download` | 2957 |
| `control-share` | 452 |
| `control-check` | 347 |
| `control-exercise` | 2442 |
| `control-expand` | 238 |
| `control-pin` | 266 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 178 |
| `control-wrap` | 183 |
| `examples` | 445 |
| `storage-codec` | 2249 |
| `stored` | 3289 |
| `share` | 655 |
| `session` | 2008 |
| `session-chip` | 717 |
| `full-window` | 1668 |
| `markdown` | 16455 |
| `editor-vim` | 38614 |
| `engine` | 22403 |
| `ahead` | 1711 |
| `launch-remote` | 1893 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1708 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 21588 |
| `highlight` | 45270 |
| `highlight-build` | 63289 |
| `items-api` | 13173 |
| `highlight-sheet` | 5217 |
| `loader` | 2250 |
| `embed` | 16723 |
| `embed-frame` | 11292 |
| `embed-page` | 10844 |
