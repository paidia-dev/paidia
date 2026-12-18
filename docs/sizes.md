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
| `below-fold` | 13043 | 188005 | 28471 | – | 229519 |
| `upgrade` | 22619 | 180133 | 28471 | – | 231223 |
| `run` | 77806 | – | 12766 | – | 90572 |
| `parts` | 79847 | – | 12766 | – | 92613 |
| `readonly-none` | 79847 | – | 12766 | 138947 | 231560 |
| `plain` | 82803 | – | 12766 | – | 95569 |
| `basic` | 201048 | – | 12766 | – | 213814 |
| `full` | 201048 | – | 28471 | – | 229519 |
| `headless` | – | – | – | – | – |
| `embed` | 214857 | – | 14792 | – | 229649 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13043 |
| `static-sheet` | 1236 |
| `upgrade` | 9576 |
| `controls` | 15442 |
| `snapshot` | 3779 |
| `pane` | 9698 |
| `playground` | 47001 |
| `html` | 1839 |
| `diagnose` | 556 |
| `control` | 8905 |
| `output` | 1618 |
| `item-host` | 725 |
| `view-code` | 1417 |
| `view-table` | 240 |
| `view-tree` | 938 |
| `view-tags` | 2136 |
| `view-goals` | 693 |
| `view-diagnostics` | 772 |
| `view-verdicts` | 489 |
| `view-graph` | 3269 |
| `view-svg` | 926 |
| `view-frame` | 3313 |
| `site-view` | 711 |
| `remote-notice` | 791 |
| `pane-toolbar` | 2519 |
| `items` | 10576 |
| `highlighter` | 20680 |
| `catalogue-check` | 873 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1468 |
| `editor-plain` | 3529 |
| `editor-lines` | 759 |
| `editor-basic` | 101930 |
| `editor-lsp` | 7646 |
| `lsp-editor` | 351 |
| `editor-capable` | 967 |
| `editor-refactor` | 1424 |
| `degradations` | 228 |
| `lsp` | 7826 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2596 |
| `bands` | 1146 |
| `marks-sheet` | 861 |
| `diff-host` | 334 |
| `marks-editor` | 776 |
| `notes` | 2643 |
| `notes-editor` | 1859 |
| `notes-lines` | 1197 |
| `editor-markers` | 2721 |
| `diff` | 1542 |
| `compare` | 1838 |
| `follow` | 488 |
| `follow-editor` | 112 |
| `cells` | 742 |
| `remote` | 574 |
| `autorun` | 521 |
| `input` | 1132 |
| `argv` | 416 |
| `input-live` | 857 |
| `steps` | 1907 |
| `stepper` | 1093 |
| `stepper-lines` | 693 |
| `input-line` | 1089 |
| `input-fields` | 1029 |
| `control-copy` | 1112 |
| `control-download` | 1357 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 251 |
| `examples` | 334 |
| `storage-codec` | 1603 |
| `stored` | 863 |
| `share` | 495 |
| `session` | 1436 |
| `session-chip` | 496 |
| `markdown` | 16455 |
| `editor-vim` | 35741 |
| `engine` | 12766 |
| `launch-remote` | 2427 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 13750 |
| `highlight` | 36340 |
| `highlight-build` | 54322 |
| `items-api` | 7570 |
| `highlight-sheet` | 3566 |
| `loader` | 2258 |
| `embed` | 12797 |
| `embed-frame` | 5625 |
| `embed-page` | 4830 |
