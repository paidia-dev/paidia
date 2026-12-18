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
| `below-fold` | 13977 | 188956 | 28435 | – | 231368 |
| `upgrade` | 23571 | 181065 | 28435 | – | 233071 |
| `run` | 79618 | – | 12713 | – | 92331 |
| `parts` | 81688 | – | 12713 | – | 94401 |
| `readonly-none` | 81688 | – | 12713 | 139037 | 233438 |
| `plain` | 84617 | – | 12713 | – | 97330 |
| `basic` | 202933 | – | 12713 | – | 215646 |
| `full` | 202933 | – | 28435 | – | 231368 |
| `headless` | – | – | – | – | – |
| `embed` | 216288 | – | 14722 | – | 231010 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13977 |
| `static-sheet` | 1236 |
| `upgrade` | 9594 |
| `controls` | 16573 |
| `snapshot` | 3787 |
| `pane` | 9734 |
| `playground` | 47597 |
| `html` | 1839 |
| `diagnose` | 555 |
| `control` | 8962 |
| `output` | 1622 |
| `item-host` | 714 |
| `view-code` | 1417 |
| `view-rare` | 1276 |
| `view-tags` | 2133 |
| `view-goals` | 694 |
| `view-diagnostics` | 800 |
| `view-graph` | 3211 |
| `view-svg` | 925 |
| `view-frame` | 3309 |
| `site-view` | 720 |
| `remote-notice` | 816 |
| `pane-toolbar` | 2541 |
| `items` | 10586 |
| `highlighter` | 20668 |
| `catalogue-check` | 869 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1469 |
| `editor-plain` | 3530 |
| `editor-lines` | 761 |
| `editor-basic` | 102014 |
| `editor-lsp` | 7662 |
| `lsp-editor` | 357 |
| `editor-capable` | 964 |
| `editor-refactor` | 1427 |
| `degradations` | 230 |
| `lsp` | 7821 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2601 |
| `bands` | 1142 |
| `marks-sheet` | 852 |
| `diff-host` | 334 |
| `marks-editor` | 784 |
| `notes` | 2417 |
| `notes-editor` | 1862 |
| `notes-lines` | 1196 |
| `editor-markers` | 2704 |
| `diff` | 1554 |
| `compare` | 1826 |
| `follow` | 481 |
| `follow-editor` | 111 |
| `cells` | 749 |
| `remote` | 568 |
| `autorun` | 286 |
| `input` | 892 |
| `argv` | 189 |
| `input-live` | 859 |
| `steps` | 2417 |
| `stepper` | 1095 |
| `stepper-lines` | 694 |
| `input-line` | 1088 |
| `input-fields` | 1030 |
| `control-copy` | 1118 |
| `control-download` | 1356 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 277 |
| `examples` | 330 |
| `storage-codec` | 1603 |
| `stored` | 860 |
| `share` | 490 |
| `session` | 1448 |
| `session-chip` | 499 |
| `markdown` | 16455 |
| `editor-vim` | 35773 |
| `engine` | 12713 |
| `launch-remote` | 2433 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14699 |
| `highlight` | 37225 |
| `highlight-build` | 55205 |
| `items-api` | 7589 |
| `highlight-sheet` | 3566 |
| `loader` | 2258 |
| `embed` | 12517 |
| `embed-frame` | 5632 |
| `embed-page` | 4971 |
