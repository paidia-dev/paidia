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
| `below-fold` | 20740 | 232184 | 41641 | – | 294565 |
| `upgrade` | 36404 | 219953 | 41641 | – | 297998 |
| `run` | 123494 | – | 21982 | – | 145476 |
| `run-click` | 20740 | – | 124736 | – | 145476 |
| `parts` | 126042 | – | 21982 | – | 148024 |
| `readonly-none` | 126042 | – | 21982 | 149089 | 297113 |
| `plain` | 128950 | – | 21982 | – | 150932 |
| `basic` | 252924 | – | 21982 | – | 274906 |
| `full` | 252924 | – | 41641 | 0 | 294565 |
| `headless` | – | – | – | – | – |
| `embed` | 271000 | – | 24396 | – | 295396 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 20740 |
| `static-sheet` | 4977 |
| `upgrade` | 15664 |
| `controls` | 23327 |
| `snapshot` | 6067 |
| `pane` | 17115 |
| `playground` | 74539 |
| `not-loaded-words` | 12477 |
| `html` | 2226 |
| `diagnose` | 1175 |
| `control` | 14460 |
| `tabs` | 2067 |
| `output` | 8524 |
| `item-host` | 895 |
| `view-code` | 1853 |
| `view-rare` | 3061 |
| `view-formula` | 2308 |
| `view-trace` | 1407 |
| `view-long-table` | 1299 |
| `view-tags` | 2458 |
| `view-goals` | 737 |
| `view-diagnostics` | 1980 |
| `view-graph` | 5704 |
| `view-svg` | 3201 |
| `view-image` | 2150 |
| `view-file` | 1358 |
| `view-frame` | 10125 |
| `view-canvas` | 1827 |
| `site-view` | 882 |
| `two-versions` | 487 |
| `remote-notice` | 906 |
| `arranged` | 2229 |
| `parts` | 938 |
| `pane-toolbar` | 4529 |
| `items` | 14732 |
| `highlighter` | 19904 |
| `catalogue-check` | 846 |
| `titles` | 1321 |
| `highlight-translate` | 17750 |
| `editor-keys` | 1453 |
| `editor-plain` | 4003 |
| `editor-lines` | 749 |
| `editor-basic` | 109321 |
| `editor-problems` | 1592 |
| `editor-search` | 5605 |
| `code-link` | 411 |
| `editor-lsp` | 8010 |
| `lsp-editor` | 393 |
| `editor-capable` | 999 |
| `editor-refactor` | 1890 |
| `editor-pointer` | 519 |
| `editor-library` | 921 |
| `degradations` | 228 |
| `lsp` | 11383 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3710 |
| `bands` | 1377 |
| `marks-sheet` | 1094 |
| `diff-host` | 334 |
| `marks-lines` | 1739 |
| `marks-editor` | 821 |
| `notes` | 5310 |
| `notes-editor` | 2364 |
| `notes-button` | 4444 |
| `checks` | 375 |
| `hints` | 639 |
| `hidden-region` | 787 |
| `files-region` | 927 |
| `editor-markers` | 2871 |
| `diff` | 2142 |
| `compare` | 2121 |
| `follow` | 553 |
| `follow-editor` | 113 |
| `cells` | 720 |
| `remote` | 858 |
| `autorun` | 288 |
| `preload` | 755 |
| `input` | 1129 |
| `argv` | 200 |
| `canvas` | 616 |
| `input-live` | 856 |
| `steps` | 3618 |
| `stepper` | 1064 |
| `stepper-lines` | 671 |
| `input-line` | 1054 |
| `hints-region` | 5564 |
| `input-fields` | 1219 |
| `control-copy` | 2279 |
| `control-download` | 2931 |
| `control-share` | 457 |
| `control-check` | 338 |
| `control-exercise` | 2424 |
| `control-expand` | 235 |
| `control-pin` | 260 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 178 |
| `control-wrap` | 177 |
| `examples` | 439 |
| `storage-codec` | 2222 |
| `stored` | 3265 |
| `share` | 652 |
| `session` | 1993 |
| `session-chip` | 716 |
| `full-window` | 1668 |
| `markdown` | 16436 |
| `editor-vim` | 38524 |
| `engine` | 21982 |
| `ahead` | 1681 |
| `launch-remote` | 2645 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1692 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 457 |
| `sandbox-threads` | 862 |
| `dagre` | 14497 |
| `index` | 21441 |
| `highlight` | 45028 |
| `highlight-build` | 63057 |
| `items-api` | 13067 |
| `highlight-sheet` | 5180 |
| `loader` | 2229 |
| `embed` | 16738 |
| `embed-frame` | 11292 |
| `embed-page` | 10844 |
